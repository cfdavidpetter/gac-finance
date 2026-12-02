import { randomUUID } from 'node:crypto';
import { ModulesContainer } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MetricsServer } from '../../src/shared/infra/observability/MetricsServer.js';
import { INSTRUMENTED } from '../../src/shared/infra/observability/UseCaseInstrumentation.js';
import { LogCapture } from '../logs.js';
import { KeycloakCleaner, type TestApp, startApp, walletActions } from './support.js';

describe('observability (e2e)', () => {
  let t: TestApp;
  const logs = new LogCapture();
  const keycloak = new KeycloakCleaner();
  const { readyUser, deposit, activeWallet } = walletActions(() => t, keycloak);

  beforeAll(async () => {
    // This file reads the info logs and the metrics endpoint; the rest of the suite runs quiet and without it.
    process.env.LOG_LEVEL = 'info';
    process.env.METRICS_PORT = '0';
    t = await startApp({ logDestination: logs });
  });

  afterAll(async () => {
    await keycloak.cleanup();
    await t?.close();
    delete process.env.METRICS_PORT;
  });

  async function scrape(): Promise<string> {
    const port = t.app.get(MetricsServer).port;
    const res = await fetch(`http://127.0.0.1:${port}/metrics`);
    expect(res.status).toBe(200);
    return res.text();
  }

  /** Lines of one request, found by the trace id the API returned. */
  function linesOf(traceId: string) {
    return logs.filter((l) => l.trace_id === traceId);
  }

  it('instruments every use case registered in the app', () => {
    const useCases = [...t.app.get(ModulesContainer).values()]
      .flatMap((module) => [...module.providers.values()])
      .map((wrapper) => wrapper.instance as object | undefined)
      .filter((instance): instance is object => !!instance && /UseCase$/.test(instance.constructor.name));

    expect(useCases.length).toBeGreaterThanOrEqual(11);
    const missing = useCases.filter((u) => !(INSTRUMENTED in u)).map((u) => u.constructor.name);
    expect(missing, 'register these with instrumentedUseCase()').toEqual([]);
  });

  it('logs the request and the use case under the trace id the client got back, with the user', async () => {
    const ana = await readyUser();

    const res = await deposit(ana.token, '2500');
    const traceId = String(res.headers['x-trace-id']);

    expect(res.status).toBe(201);
    expect(traceId).toMatch(/^[0-9a-f]{32}$/);
    const lines = linesOf(traceId);
    expect(lines.find((l) => l.msg === 'DepositUseCase completed')).toMatchObject({
      level: 'info',
      usecase: 'DepositUseCase',
      outcome: 'ok',
      user_id: ana.userId,
      input: { userId: ana.userId, amountCents: '2500' },
    });
    expect(lines.find((l) => l.msg === 'request completed')).toMatchObject({
      method: 'POST',
      route: '/wallet/deposits',
      status: 201,
      user_id: ana.userId,
    });
    expect(JSON.stringify(lines)).not.toContain('idempotency');
  });

  it('reuses the trace id the BFF sends', async () => {
    const traceId = randomUUID().replace(/-/g, '');

    const res = await t.request({ method: 'GET', url: '/health/live', headers: { 'x-trace-id': traceId } });

    expect(res.headers['x-trace-id']).toBe(traceId);
  });

  it('never writes the password, and masks the email, when someone signs up', async () => {
    const email = `obs-${randomUUID()}@gac.dev`;
    keycloak.track(email);

    const res = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: 'Secret123', firstName: 'Ana', lastName: 'Souza' } });

    expect(res.status).toBe(201);
    const line = linesOf(String(res.headers['x-trace-id'])).find((l) => l.msg === 'SignUpUseCase completed')!;
    expect(line.input).toEqual({ email: 'ob•••@gac.dev', firstName: 'Ana', lastName: 'Souza' });
    expect(JSON.stringify(logs.lines)).not.toContain('Secret123');
    expect(JSON.stringify(logs.lines)).not.toContain(email);
  });

  it('follows the sign up into the wallet provisioning that the outbox runs later', async () => {
    const email = `obs-${randomUUID()}@gac.dev`;
    keycloak.track(email);
    const signUp = await t.request({ method: 'POST', url: '/auth/signup', body: { email, password: 'Secret123', firstName: 'Ana', lastName: 'Souza' } });
    const traceId = String(signUp.headers['x-trace-id']);
    const signIn = await t.request({ method: 'POST', url: '/auth/signin', body: { email, password: 'Secret123' } });
    await activeWallet(signIn.body.accessToken);

    // It ran in the relay, outside any request, and still carries the sign up's trace id.
    expect(linesOf(traceId).find((l) => l.msg === 'ProvisionWalletUseCase completed')).toMatchObject({
      outcome: 'ok',
      input: { userId: signUp.body.id },
    });
  });

  it('logs a refused transfer as a warning with its code', async () => {
    const [ana, bruno] = [await readyUser(), await readyUser({ firstName: 'Bruno', lastName: 'Lima' })];

    const res = await t.request({
      method: 'POST',
      url: '/wallet/transfers',
      token: ana.token,
      body: { recipientId: bruno.userId, amountCents: '5000' },
      headers: { 'idempotency-key': randomUUID() },
    });

    expect(res.status).toBe(422);
    expect(linesOf(String(res.headers['x-trace-id'])).find((l) => l.usecase === 'TransferUseCase')).toMatchObject({
      level: 'warn',
      outcome: 'INSUFFICIENT_BALANCE',
      msg: 'TransferUseCase failed: INSUFFICIENT_BALANCE',
    });
  });

  it('exposes the metrics on their own port, never on the API port', async () => {
    const text = await scrape();

    expect(text).toContain('usecase_duration_seconds_count{usecase="DepositUseCase",outcome="ok"}');
    expect(text).toContain('usecase_duration_seconds_count{usecase="TransferUseCase",outcome="INSUFFICIENT_BALANCE"} 1');
    expect(text).toMatch(/http_server_request_duration_seconds_count\{method="POST",route="\/wallet\/deposits",status_code="201"\} \d+/);
    expect(text).toMatch(/http_client_request_duration_seconds_count\{peer="[^"]+",method="POST",status_code="\d+"\}/);
    expect(text).toMatch(/wallet_operations\{type="DEPOSIT",status="POSTED"\} \d+/);
    expect(text).toMatch(/wallet_operations_amount_cents\{type="DEPOSIT",status="POSTED"\} \d+/);
    expect(text).toContain('wallet_operations_stuck_pending 0');
    expect(text).toMatch(/outbox_pending_events \d+/);
    expect(text).toMatch(/outbox_deliveries_total\{type="identity.user_registered",result="published"\} \d+/);

    expect((await t.request({ method: 'GET', url: '/metrics' })).status).toBe(404);
    const port = t.app.get(MetricsServer).port;
    expect((await fetch(`http://127.0.0.1:${port}/other`)).status).toBe(404);
  });

  it('groups unknown URLs under one route label', async () => {
    await t.request({ method: 'GET', url: `/nope/${randomUUID()}` });

    expect(await scrape()).toMatch(/http_server_request_duration_seconds_count\{method="GET",route="unmatched",status_code="404"\} \d+/);
  });
});
