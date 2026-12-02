import { Inject, Injectable } from '@nestjs/common';
import { ConcurrencyException, type UowRepository } from '@gac/core';
import type { Kysely } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import type { DB } from '../../../../shared/infra/database/types.js';
import type { Wallet } from '../../domain/aggregates/Wallet.js';
import { WalletAlreadyExistsException } from '../../domain/exceptions/index.js';
import type { WalletRepository } from '../../domain/repositories/WalletRepository.js';
import { isUniqueViolation } from '../../../../shared/infra/database/isUniqueViolation.js';
import { WalletPersistenceMapper } from './WalletPersistenceMapper.js';

@Injectable()
export class KyselyWalletRepository extends BaseKyselyRepository implements WalletRepository, UowRepository<Wallet> {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async findByUserId(userId: string): Promise<Wallet | null> {
    const row = await this.qb().selectFrom('wallets').selectAll().where('user_id', '=', userId).executeTakeFirst();
    return row ? WalletPersistenceMapper.toDomain(row) : null;
  }

  async findManyByIds(ids: string[]): Promise<Wallet[]> {
    if (!ids.length) return [];
    const rows = await this.qb().selectFrom('wallets').selectAll().where('id', 'in', ids).execute();
    return rows.map((row) => WalletPersistenceMapper.toDomain(row));
  }

  async create(wallet: Wallet): Promise<void> {
    try {
      await this.qb().insertInto('wallets').values(WalletPersistenceMapper.toRow(wallet)).execute();
    } catch (error) {
      if (isUniqueViolation(error, 'wallets_user_id_key')) throw new WalletAlreadyExistsException();
      throw error;
    }
  }

  async update(wallet: Wallet): Promise<void> {
    const { id: _id, user_id: _userId, created_at: _createdAt, ...row } = WalletPersistenceMapper.toRow(wallet);
    const res = await this.qb()
      .updateTable('wallets')
      .set({ ...row, version: wallet.version + 1 })
      .where('id', '=', wallet.id.value)
      .where('version', '=', wallet.version)
      .executeTakeFirst();
    if (res.numUpdatedRows === 0n) throw new ConcurrencyException('Wallet', wallet.id.value);
    wallet.bumpVersion();
  }

  async delete(): Promise<void> {
    throw new Error('wallets are never deleted');
  }
}
