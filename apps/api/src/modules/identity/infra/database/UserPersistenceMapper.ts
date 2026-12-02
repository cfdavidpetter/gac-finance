import type { Insertable, Selectable } from 'kysely';
import type { UsersTable } from '../../../../shared/infra/database/types.js';
import { User } from '../../domain/aggregates/User.js';

export const UserPersistenceMapper = {
  toRow(user: User): Insertable<UsersTable> {
    return {
      id: user.id.value,
      subject: user.subject,
      email: user.email,
      first_name: user.firstName,
      last_name: user.lastName,
      search_text: user.searchText,
      version: user.version,
      created_at: user.createdAt,
    };
  },

  toDomain(row: Selectable<UsersTable>): User {
    return User.restore({
      id: row.id,
      subject: row.subject,
      email: row.email,
      firstName: row.first_name,
      lastName: row.last_name,
      createdAt: row.created_at,
      version: row.version,
    });
  },
};
