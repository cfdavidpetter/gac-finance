import type { UseCase } from '@gac/core';
import type { WalletResponse } from '@gac/contracts';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import type { GetWalletRequest } from '../dtos/inputs.js';
import { WalletNotFoundException } from '../exceptions/index.js';
import { toWalletResponse } from '../mappers/responses.js';
import type { LedgerBalanceReader } from '../ports/Ledger.js';

/** The wallet with its balance read from the ledger. No balance while the ledger account does not exist. */
export class GetWalletUseCase implements UseCase<GetWalletRequest, WalletResponse> {
  constructor(
    private readonly wallets: WalletRepository,
    private readonly ledger: LedgerBalanceReader,
  ) {}

  async execute(request: GetWalletRequest): Promise<WalletResponse> {
    const wallet = await this.wallets.findByUserId(request.props.userId);
    if (!wallet) throw new WalletNotFoundException();

    if (wallet.status === 'PROVISIONING') return toWalletResponse(wallet, null);
    const balance = await this.ledger.balanceOf(wallet.ledgerAccount, wallet.currency);
    return toWalletResponse(wallet, balance);
  }
}
