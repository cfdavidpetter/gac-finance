import { describe, expect, it } from 'vitest';
import { Metrics } from './Metrics.js';

describe('Metrics', () => {
  it('exposes the API metrics and the process defaults in the Prometheus format', async () => {
    const metrics = new Metrics();
    metrics.useCaseDuration.observe({ usecase: 'DepositUseCase', outcome: 'ok' }, 0.02);

    const text = await metrics.render();

    expect(text).toContain('usecase_duration_seconds_count{usecase="DepositUseCase",outcome="ok"} 1');
    expect(text).toContain('# TYPE http_server_request_duration_seconds histogram');
    expect(text).toContain('process_cpu_seconds_total');
    expect(metrics.contentType).toContain('text/plain');
  });

  it('reads gauges when scraped, dropping series that are gone', async () => {
    const metrics = new Metrics();
    let rows = [{ status: 'POSTED', n: 3 }, { status: 'PENDING', n: 1 }];
    metrics.gauge('demo_total', 'demo', ['status'], async (set) => {
      for (const r of rows) set({ status: r.status }, r.n);
    });

    expect(await metrics.render()).toContain('demo_total{status="PENDING"} 1');
    rows = [{ status: 'POSTED', n: 4 }];
    const text = await metrics.render();

    expect(text).toContain('demo_total{status="POSTED"} 4');
    expect(text).not.toContain('demo_total{status="PENDING"}');
  });

  it('keeps registries apart, so two apps in one process do not clash', () => {
    expect(() => [new Metrics(), new Metrics()]).not.toThrow();
  });
});
