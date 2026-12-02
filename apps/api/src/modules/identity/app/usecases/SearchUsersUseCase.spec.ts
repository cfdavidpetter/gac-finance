import { BadRequestException } from '@gac/core';
import { describe, expect, it, vi } from 'vitest';
import { User } from '../../domain/aggregates/User.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import { SearchQuery } from '../../domain/vo/SearchQuery.js';
import { SearchUsersRequest } from '../dtos/inputs.js';
import { maskEmail } from '../mappers/responses.js';
import { SearchUsersUseCase } from './SearchUsersUseCase.js';

const callerId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const now = new Date('2026-12-01T12:00:00Z');

function setup(found: User[] = []) {
  const users = { findById: vi.fn(), findBySubject: vi.fn(), existsByEmail: vi.fn(), search: vi.fn().mockResolvedValue(found) };
  const useCase = new SearchUsersUseCase(users as unknown as UserRepository);
  return { users, search: async (query: unknown) => useCase.execute(new SearchUsersRequest({ userId: callerId, query })) };
}

describe('SearchUsersUseCase', () => {
  it('answers name and masked email of each match, never the full email', async () => {
    const maria = User.register({ subject: 'kc-2', email: 'maria.souza@gmail.com', firstName: 'Maria', lastName: 'Souza', now });
    const { search } = setup([maria]);

    expect(await search('maria')).toEqual({ items: [{ id: maria.id.value, name: 'Maria Souza', maskedEmail: 'ma•••@gmail.com' }] });
  });

  it('searches the normalized terms, leaving the caller out, at most 5 results', async () => {
    const { users, search } = setup();
    await search('  Souza MARIA ');

    const [query, excluded, limit] = users.search.mock.calls[0]!;
    expect(query).toBeInstanceOf(SearchQuery);
    expect((query as SearchQuery).terms).toEqual(['souza', 'maria']);
    expect(excluded).toBe(callerId);
    expect(limit).toBe(5);
  });

  it.each([
    ['too short', 'ab'],
    ['missing', undefined],
    ['not text', ['maria']],
  ])('refuses a query that is %s', async (_, query) => {
    const { users, search } = setup();
    await expect(search(query)).rejects.toBeInstanceOf(BadRequestException);
    expect(users.search).not.toHaveBeenCalled();
  });
});

describe('maskEmail', () => {
  it.each([
    ['maria.souza@gmail.com', 'ma•••@gmail.com'],
    ['joao@empresa.com.br', 'jo•••@empresa.com.br'],
    ['ana@gac.dev', 'a•••@gac.dev'],
    ['b@gac.dev', 'b•••@gac.dev'],
  ])('%s -> %s', (email, masked) => {
    expect(maskEmail(email)).toBe(masked);
  });
});
