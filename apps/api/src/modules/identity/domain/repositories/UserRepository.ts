import type { User } from '../aggregates/User.js';

/** Read side of users. Writes go through the UnitOfWork. */
export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findBySubject(subject: string): Promise<User | null>;
  existsByEmail(email: string): Promise<boolean>;
}
