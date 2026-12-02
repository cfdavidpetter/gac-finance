import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/aggregates/User.js';
import { UserAuthResolver } from './UserAuthResolver.js';

const id = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';

describe('UserAuthResolver', () => {
  it('returns the local id of the user with that subject', async () => {
    const user = User.restore({ id, subject: 'kc-1', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', createdAt: new Date(), version: 0 });
    const users = { findById: vi.fn(), findBySubject: vi.fn().mockResolvedValue(user), existsByEmail: vi.fn(), search: vi.fn() };

    await expect(new UserAuthResolver(users).userIdBySubject('kc-1')).resolves.toBe(id);
    expect(users.findBySubject).toHaveBeenCalledWith('kc-1');
  });

  it('returns null when no local user has that subject', async () => {
    const users = { findById: vi.fn(), findBySubject: vi.fn().mockResolvedValue(null), existsByEmail: vi.fn(), search: vi.fn() };
    await expect(new UserAuthResolver(users).userIdBySubject('kc-unknown')).resolves.toBeNull();
  });
});
