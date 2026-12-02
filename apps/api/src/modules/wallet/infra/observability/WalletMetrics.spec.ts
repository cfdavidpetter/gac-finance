import { describe, expect, it, vi } from 'vitest';
import { Metrics } from '../../../../shared/infra/observability/Metrics.js';
import { WalletMetrics } from './WalletMetrics.js';

const NOW = new Date('2026-12-02T15:00:00Z');

describe('WalletMetrics', () => {
  it('reports the operations by type and status, and the ones stuck PENDING for over a minute', async () => {
    const metrics = new Metrics();
    const stats = {
      operationTotals: vi.fn(async () => [
        { type: 'TRANSFER', status: 'POSTED', count: 3, amountCents: 7500 },
        { type: 'DEPOSIT', status: 'PENDING', count: 1, amountCents: 1000 },
      ]),
      stuckPending: vi.fn(async () => 1),
    };
    new WalletMetrics(metrics, stats, { now: () => NOW }).onModuleInit();

    const text = await metrics.render();

    expect(text).toContain('wallet_operations{type="TRANSFER",status="POSTED"} 3');
    expect(text).toContain('wallet_operations_amount_cents{type="TRANSFER",status="POSTED"} 7500');
    expect(text).toContain('wallet_operations{type="DEPOSIT",status="PENDING"} 1');
    expect(text).toContain('wallet_operations_stuck_pending 1');
    expect(stats.stuckPending).toHaveBeenCalledWith(new Date('2026-12-02T14:59:00Z'));
  });
});
