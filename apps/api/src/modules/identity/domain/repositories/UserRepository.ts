import type { User } from '../aggregates/User.js';
import type { SearchQuery } from '../vo/SearchQuery.js';

/** Read side of users. Writes go through the UnitOfWork. */
export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findBySubject(subject: string): Promise<User | null>;
  existsByEmail(email: string): Promise<boolean>;
  /** Users matching every term, exact email first, then the closest names. Never includes `excludeId`. */
  search(query: SearchQuery, excludeId: string, limit: number): Promise<User[]>;
}
