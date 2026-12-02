import type { OnModuleInit } from '@nestjs/common';
import type { Clock } from '@gac/core';
import type { Metrics } from '../../../../shared/infra/observability/Metrics.js';
import type { KyselyWalletStats } from '../database/KyselyWalletStats.js';

/** PENDING for longer than this is no longer a ledger round trip: the outcome is unknown. */
const STUCK_AFTER_MS = 60_000;

/** Wallet gauges, read from the database on every scrape, so every API instance reports the same numbers. */
export class WalletMetrics implements OnModuleInit {
  constructor(
    private readonly metrics: Metrics,
    private readonly stats: Pick<KyselyWalletStats, 'operationTotals' | 'stuckPending'>,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    const labels = ['type', 'status'] as const;
    this.metrics.gauge('wallet_operations', 'Operations ever recorded, by type and status', labels, async (set) => {
      for (const t of await this.stats.operationTotals()) set({ type: t.type, status: t.status }, t.count);
    });
    this.metrics.gauge('wallet_operations_amount_cents', 'Sum of the amounts, by type and status', labels, async (set) => {
      for (const t of await this.stats.operationTotals()) set({ type: t.type, status: t.status }, t.amountCents);
    });
    this.metrics.gauge('wallet_operations_stuck_pending', 'Operations PENDING for more than a minute', [], async (set) =>
      set({}, await this.stats.stuckPending(new Date(this.clock.now().getTime() - STUCK_AFTER_MS))),
    );
  }
}
