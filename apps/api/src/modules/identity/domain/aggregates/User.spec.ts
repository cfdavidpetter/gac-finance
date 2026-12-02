import { InvalidValueException } from '@gac/core';
import { describe, expect, it } from 'vitest';
import { UserRegistered } from '../events/UserRegistered.js';
import { User } from './User.js';

const now = new Date('2026-12-01T12:00:00Z');

describe('User', () => {
  it('register normalizes the data and raises UserRegistered', () => {
    const user = User.register({ subject: 'kc-1', email: ' Ana@GAC.dev', firstName: ' Ana', lastName: 'Souza ', now });

    expect(user).toMatchObject({ subject: 'kc-1', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', createdAt: now });
    expect(user.version).toBe(0);

    const events = user.pullEvents();
    expect(events).toHaveLength(1);
    expect(events[0]).toBeInstanceOf(UserRegistered);
    expect(events[0]).toMatchObject({
      type: 'identity.user_registered',
      occurredOn: now,
      payload: { userId: user.id.value, email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza' },
    });
  });

  it('is searchable by name, surname and email, without accents or case', () => {
    const user = User.register({ subject: 'kc-1', email: 'Joao.C@GAC.dev', firstName: 'João', lastName: 'Conceição', now });
    expect(user.searchText).toBe('joao conceicao joao.c@gac.dev');
  });

  it('register rejects a blank subject', () => {
    expect(() => User.register({ subject: ' ', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', now })).toThrow(
      InvalidValueException,
    );
  });

  it('restore keeps id and version and raises no events', () => {
    const id = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
    const user = User.restore({ id, subject: 'kc-1', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', createdAt: now, version: 2 });
    expect(user.id.value).toBe(id);
    expect(user.version).toBe(2);
    expect(user.pullEvents()).toEqual([]);
  });
});
