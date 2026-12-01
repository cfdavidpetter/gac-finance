import { Inject, Injectable } from '@nestjs/common';
import { ConcurrencyException, type UowRepository } from '@gac/core';
import type { Kysely } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import type { DB } from '../../../../shared/infra/database/types.js';
import type { User } from '../../domain/aggregates/User.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import { UserPersistenceMapper } from './UserPersistenceMapper.js';

const UNIQUE_VIOLATION = '23505';

@Injectable()
export class KyselyUserRepository extends BaseKyselyRepository implements UserRepository, UowRepository<User> {
  constructor(@Inject(KYSELY) db: Kysely<DB>, tx: TransactionContext) {
    super(db, tx);
  }

  async findById(id: string): Promise<User | null> {
    const row = await this.qb().selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
    return row ? UserPersistenceMapper.toDomain(row) : null;
  }

  async findBySubject(subject: string): Promise<User | null> {
    const row = await this.qb().selectFrom('users').selectAll().where('subject', '=', subject).executeTakeFirst();
    return row ? UserPersistenceMapper.toDomain(row) : null;
  }

  async existsByEmail(email: string): Promise<boolean> {
    const row = await this.qb().selectFrom('users').select('id').where('email', '=', email).executeTakeFirst();
    return !!row;
  }

  async create(user: User): Promise<void> {
    try {
      await this.qb().insertInto('users').values(UserPersistenceMapper.toRow(user)).execute();
    } catch (error) {
      // Two concurrent sign ups with the same email: the loser lands here.
      if (isUniqueViolation(error, 'users_email_key')) throw new EmailAlreadyRegisteredException();
      throw error;
    }
  }

  async update(user: User): Promise<void> {
    const { id: _id, created_at: _createdAt, ...row } = UserPersistenceMapper.toRow(user);
    const res = await this.qb()
      .updateTable('users')
      .set({ ...row, version: user.version + 1 })
      .where('id', '=', user.id.value)
      .where('version', '=', user.version)
      .executeTakeFirst();
    if (res.numUpdatedRows === 0n) throw new ConcurrencyException('User', user.id.value);
    user.bumpVersion();
  }

  async delete(user: User): Promise<void> {
    await this.qb().deleteFrom('users').where('id', '=', user.id.value).execute();
  }
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: unknown; constraint?: unknown };
  return e?.code === UNIQUE_VIOLATION && e.constraint === constraint;
}
