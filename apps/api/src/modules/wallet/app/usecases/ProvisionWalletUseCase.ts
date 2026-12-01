import type { Clock, UnitOfWork, UseCase } from '@gac/core';
import { Wallet } from '../../domain/aggregates/Wallet.js';
import { WalletAlreadyExistsException } from '../../domain/exceptions/index.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { ProvisionWalletRequest } from '../dtos/inputs.js';
import type { LedgerAccountProvisioner } from '../ports/Ledger.js';

/**
 * Gives a user their wallet: the row first (PROVISIONING), then the ledger account, then ACTIVE.
 * Idempotent, so it can run again after a failure at any step, or for a duplicated event.
 */
export class ProvisionWalletUseCase implements UseCase<ProvisionWalletRequest, void> {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerAccountProvisioner,
    private readonly clock: Clock,
  ) {}

  async execute(request: ProvisionWalletRequest): Promise<void> {
    const { userId } = request.props;
    const wallet = (await this.wallets.findByUserId(userId)) ?? (await this.open(userId));
    if (wallet.status !== 'PROVISIONING') return;

    await this.ledger.provision(wallet.ledgerAccount, { walletId: wallet.id.value, userId });

    wallet.activate(this.clock.now());
    await this.uow.run(async (scope) => scope.registerDirty(wallet));
  }

  private async open(userId: string): Promise<Wallet> {
    const wallet = Wallet.open({ userId, now: this.clock.now() });
    try {
      await this.uow.run(async (scope) => scope.registerNew(wallet));
      return wallet;
    } catch (error) {
      // A concurrent delivery of the same event created it first.
      if (!(error instanceof WalletAlreadyExistsException)) throw error;
      const existing = await this.wallets.findByUserId(userId);
      if (!existing) throw error;
      return existing;
    }
  }
}
