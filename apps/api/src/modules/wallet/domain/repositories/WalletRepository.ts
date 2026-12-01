import type { Wallet } from '../aggregates/Wallet.js';

/** Read side of wallets. Writes go through the UnitOfWork. */
export interface WalletRepository {
  findByUserId(userId: string): Promise<Wallet | null>;
}
