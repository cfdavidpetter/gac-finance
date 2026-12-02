import { Inject, Injectable } from '@nestjs/common';
import { ConcurrencyException, type UowRepository } from '@gac/core';
import { type Kysely, sql } from 'kysely';
import { BaseKyselyRepository } from '../../../../shared/infra/database/BaseKyselyRepository.js';
import { TransactionContext } from '../../../../shared/infra/database/TransactionContext.js';
import { KYSELY } from '../../../../shared/infra/database/tokens.js';
import { isUniqueViolation } from '../../../../shared/infra/database/isUniqueViolation.js';
import type { DB } from '../../../../shared/infra/database/types.js';
import type { User } from '../../domain/aggregates/User.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import type { SearchQuery } from '../../domain/vo/SearchQuery.js';
import { UserPersistenceMapper } from './UserPersistenceMapper.js';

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

  /** Each term is a LIKE '%term%' served by the trigram index on search_text. */
  async search(query: SearchQuery, excludeId: string, limit: number): Promise<User[]> {
    let builder = this.qb().selectFrom('users').selectAll().where('id', '!=', excludeId);
    for (const term of query.terms) builder = builder.where('search_text', 'like', `%${escapeLike(term)}%`);

    const rows = await builder
      .orderBy(sql`email = ${query.text}`, 'desc')
      .orderBy(sql`similarity(search_text, ${query.text})`, 'desc')
      .orderBy('first_name')
      .orderBy('last_name')
      .orderBy('id')
      .limit(limit)
      .execute();
    return rows.map(UserPersistenceMapper.toDomain);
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

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}
