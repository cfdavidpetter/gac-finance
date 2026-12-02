import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LogCapture } from '../logs.js';
import { installTestTracing } from '../tracing.js';
import { KeycloakCleaner, type TestApp, startApp, walletActions } from './support.js';

// Tracing on, as `--import ./dist/instrumentation.js` would set it up (minus the library patches).
const spans = installTestTracing();

describe('tracing (e2e)', () => {
  let t: TestApp;
  const logs = new LogCapture();
  const keycloak = new KeycloakCleaner();
  const { activeWallet } = walletActions(() => t, keycloak);

  beforeAll(async () => {
    process.env.LOG_LEVEL = 'info';
    t = await startApp({ logDestination: logs });
  });

  afterAll(async () => {
    await keycloak.cleanup();
    await t?.close();
  });

  it('shows the whole path of a sign up: the use case, the outbox delivery and the wallet provisioning, in one trace', async () => {
    const email = `trace-${randomUUID()}@gac.dev`;
    keycloak.track(email);

    const signUp = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: 'Secret123', firstName: 'Ana', lastName: 'Souza' } });
    const signIn = await t.request({ method: 'POST', url: '/auth/signin', body: { email, password: 'Secret123' } });
    await activeWallet(signIn.body.accessToken);

    const finished = spans.getFinishedSpans();
    const root = finished.find((s) => s.name === 'usecase SignUpUseCase' && s.attributes['usecase.outcome'] === 'ok')!;
    const traceId = root.spanContext().traceId;
    const inTrace = finished.filter((s) => s.spanContext().traceId === traceId);
    const delivery = inTrace.find((s) => s.name === 'outbox deliver identity.user_registered')!;
    const provision = inTrace.find((s) => s.name === 'usecase ProvisionWalletUseCase')!;

    expect(delivery.parentSpanContext?.spanId).toBe(root.spanContext().spanId);
    expect(provision.parentSpanContext?.spanId).toBe(delivery.spanContext().spanId);
    expect(provision.attributes['usecase.outcome']).toBe('ok');

    // The log lines point at the same trace, so Grafana can jump from one to the other.
    expect(logs.find((l) => l.msg === 'ProvisionWalletUseCase completed' && l.input?.userId === signUp.body.id)).toMatchObject({
      trace_id: traceId,
      span_id: provision.spanContext().spanId,
    });
  });
});
