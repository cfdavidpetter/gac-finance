import type { Insertable, Selectable } from 'kysely';
import type { WalletsTable } from '../../../../shared/infra/database/types.js';
import { Wallet } from '../../domain/aggregates/Wallet.js';

export const WalletPersistenceMapper = {
  toRow(wallet: Wallet): Insertable<WalletsTable> {
    return {
      id: wallet.id.value,
      user_id: wallet.userId,
      currency: wallet.currency,
      status: wallet.status,
      version: wallet.version,
      created_at: wallet.createdAt,
      updated_at: wallet.updatedAt,
    };
  },

  toDomain(row: Selectable<WalletsTable>): Wallet {
    return Wallet.restore({
      id: row.id,
      userId: row.user_id,
      currency: row.currency,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      version: row.version,
    });
  },
};
