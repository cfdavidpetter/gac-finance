import { Counter, collectDefaultMetrics, Gauge, Histogram, Registry } from 'prom-client';

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

/**
 * Every metric the API exposes. Labels never carry user ids, emails or amounts: each label value becomes a
 * separate series in Prometheus.
 */
export class Metrics {
  readonly registry = new Registry();

  readonly httpServerDuration = new Histogram({
    name: 'http_server_request_duration_seconds',
    help: 'HTTP requests handled by the API',
    labelNames: ['method', 'route', 'status_code'] as const,
    buckets: DURATION_BUCKETS,
    registers: [this.registry],
  });

  readonly httpClientDuration = new Histogram({
    name: 'http_client_request_duration_seconds',
    help: 'Calls the API makes to other services (Keycloak, ledger)',
    labelNames: ['peer', 'method', 'status_code'] as const,
    buckets: DURATION_BUCKETS,
    registers: [this.registry],
  });

  readonly useCaseDuration = new Histogram({
    name: 'usecase_duration_seconds',
    help: 'Use case executions; outcome is "ok", the error code, or "unexpected"',
    labelNames: ['usecase', 'outcome'] as const,
    buckets: DURATION_BUCKETS,
    registers: [this.registry],
  });

  readonly outboxDeliveries = new Counter({
    name: 'outbox_deliveries_total',
    help: 'Outbox event deliveries by result',
    labelNames: ['type', 'result'] as const,
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry });
  }

  /** A gauge read when Prometheus scrapes, e.g. counted from the database. */
  gauge<L extends string>(name: string, help: string, labelNames: readonly L[], read: (set: (labels: Record<L, string>, value: number) => void) => Promise<void>) {
    return new Gauge({
      name,
      help,
      labelNames,
      registers: [this.registry],
      async collect() {
        this.reset();
        await read((labels, value) => this.set(labels, value));
      },
    });
  }

  render(): Promise<string> {
    return this.registry.metrics();
  }

  get contentType(): string {
    return this.registry.contentType;
  }
}
