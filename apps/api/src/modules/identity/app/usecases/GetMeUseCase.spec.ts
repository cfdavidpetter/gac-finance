import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/aggregates/User.js';
import { GetMeRequest } from '../dtos/inputs.js';
import { UserNotFoundException } from '../exceptions/index.js';
import { GetMeUseCase } from './GetMeUseCase.js';

const id = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const createdAt = new Date('2026-12-01T12:00:00Z');

describe('GetMeUseCase', () => {
  it('returns the user profile', async () => {
    const user = User.restore({ id, subject: 'kc-1', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', createdAt, version: 0 });
    const users = { findById: vi.fn().mockResolvedValue(user), findBySubject: vi.fn(), existsByEmail: vi.fn(), search: vi.fn() };

    await expect(new GetMeUseCase(users).execute(new GetMeRequest({ userId: id }))).resolves.toEqual({
      id,
      email: 'ana@gac.dev',
      firstName: 'Ana',
      lastName: 'Souza',
      createdAt: createdAt.toISOString(),
    });
    expect(users.findById).toHaveBeenCalledWith(id);
  });

  it('throws UserNotFoundException when the user does not exist', async () => {
    const users = { findById: vi.fn().mockResolvedValue(null), findBySubject: vi.fn(), existsByEmail: vi.fn(), search: vi.fn() };
    await expect(new GetMeUseCase(users).execute(new GetMeRequest({ userId: id }))).rejects.toBeInstanceOf(UserNotFoundException);
  });
});
