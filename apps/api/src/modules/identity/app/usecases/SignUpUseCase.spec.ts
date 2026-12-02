import { BadRequestException, type Entity, type Logger, type UnitOfWork, type UnitOfWorkScope } from '@gac/core';
import { beforeEach, describe, expect, it, type Mocked, vi } from 'vitest';
import { User } from '../../domain/aggregates/User.js';
import { EmailAlreadyRegisteredException } from '../../domain/exceptions/EmailAlreadyRegisteredException.js';
import type { UserRepository } from '../../domain/repositories/UserRepository.js';
import { SignUpRequest } from '../dtos/inputs.js';
import { PasswordRejectedException } from '../exceptions/index.js';
import type { IdentityProvider } from '../ports/IdentityProvider.js';
import { SignUpUseCase } from './SignUpUseCase.js';

const NOW = new Date('2026-12-01T12:00:00Z');

/** Commits by copying the registered entities to `committed`; `failWith` simulates a failed transaction. */
class FakeUnitOfWork implements UnitOfWork {
  committed: Entity<unknown>[] = [];
  failWith?: Error;

  async run<T>(work: (scope: UnitOfWorkScope) => Promise<T>): Promise<T> {
    const pending: Entity<unknown>[] = [];
    const scope: UnitOfWorkScope = {
      registerNew: (e) => pending.push(e),
      registerDirty: (e) => pending.push(e),
      registerRemoved: (e) => pending.push(e),
    };
    const result = await work(scope);
    if (this.failWith) throw this.failWith;
    this.committed.push(...pending);
    return result;
  }
}

const body = { email: ' Ana@GAC.dev ', password: 'Secret123', firstName: 'Ana', lastName: 'Souza' };

describe('SignUpUseCase', () => {
  let uow: FakeUnitOfWork;
  let users: Mocked<UserRepository>;
  let identity: Mocked<IdentityProvider>;
  let logger: Mocked<Logger>;
  let useCase: SignUpUseCase;

  beforeEach(() => {
    uow = new FakeUnitOfWork();
    users = { findById: vi.fn(), findBySubject: vi.fn(), existsByEmail: vi.fn().mockResolvedValue(false), search: vi.fn() };
    identity = {
      createUser: vi.fn<IdentityProvider['createUser']>().mockResolvedValue({ subject: 'kc-sub-1' }),
      deleteUser: vi.fn<IdentityProvider['deleteUser']>().mockResolvedValue(undefined),
      signIn: vi.fn(),
      verifyCredentials: vi.fn<IdentityProvider['verifyCredentials']>().mockResolvedValue(null),
      refresh: vi.fn(),
      signOut: vi.fn(),
    };
    logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    useCase = new SignUpUseCase(uow, users, identity, { now: () => NOW }, logger);
  });

  it('creates the identity, persists the user with UserRegistered and returns it', async () => {
    const result = await useCase.execute(new SignUpRequest(body));

    expect(identity.createUser).toHaveBeenCalledWith({ email: 'ana@gac.dev', password: 'Secret123', firstName: 'Ana', lastName: 'Souza' });
    expect(uow.committed).toHaveLength(1);
    const user = uow.committed[0] as User;
    expect(user).toBeInstanceOf(User);
    expect(user.subject).toBe('kc-sub-1');
    expect(user.pullEvents().map((e) => e.type)).toEqual(['identity.user_registered']);
    expect(result).toEqual({
      id: user.id.value,
      email: 'ana@gac.dev',
      firstName: 'Ana',
      lastName: 'Souza',
      createdAt: NOW.toISOString(),
    });
  });

  it('rejects an email already registered locally without calling the identity provider', async () => {
    users.existsByEmail.mockResolvedValue(true);
    await expect(useCase.execute(new SignUpRequest(body))).rejects.toBeInstanceOf(EmailAlreadyRegisteredException);
    expect(users.existsByEmail).toHaveBeenCalledWith('ana@gac.dev');
    expect(identity.createUser).not.toHaveBeenCalled();
  });

  it('propagates identity provider errors and writes nothing', async () => {
    identity.createUser.mockRejectedValue(new PasswordRejectedException('too weak'));
    await expect(useCase.execute(new SignUpRequest(body))).rejects.toBeInstanceOf(PasswordRejectedException);
    expect(uow.committed).toEqual([]);
    expect(identity.deleteUser).not.toHaveBeenCalled();
  });

  it('deletes the identity when the local transaction fails, and rethrows the original error', async () => {
    const dbError = new Error('db down');
    uow.failWith = dbError;
    await expect(useCase.execute(new SignUpRequest(body))).rejects.toBe(dbError);
    expect(identity.deleteUser).toHaveBeenCalledWith('kc-sub-1');
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs the identity left behind when the compensation also fails, and still rethrows the original error', async () => {
    const dbError = new Error('db down');
    uow.failWith = dbError;
    identity.deleteUser.mockRejectedValue(new Error('keycloak down'));
    await expect(useCase.execute(new SignUpRequest(body))).rejects.toBe(dbError);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('without a local user'),
      expect.objectContaining({ subject: 'kc-sub-1' }),
    );
  });

  describe('identity that exists only in the provider', () => {
    beforeEach(() => {
      identity.createUser.mockRejectedValue(new EmailAlreadyRegisteredException());
    });

    it('completes the registration when the password matches', async () => {
      identity.verifyCredentials.mockResolvedValue({ subject: 'kc-orphan' });

      const result = await useCase.execute(new SignUpRequest(body));

      expect(identity.verifyCredentials).toHaveBeenCalledWith({ email: 'ana@gac.dev', password: 'Secret123' });
      const user = uow.committed[0] as User;
      expect(user.subject).toBe('kc-orphan');
      expect(user.pullEvents().map((e) => e.type)).toEqual(['identity.user_registered']);
      expect(result.email).toBe('ana@gac.dev');
      expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('recovered'), { subject: 'kc-orphan' });
    });

    it('answers EMAIL_ALREADY_REGISTERED when the password does not match', async () => {
      await expect(useCase.execute(new SignUpRequest(body))).rejects.toBeInstanceOf(EmailAlreadyRegisteredException);
      expect(uow.committed).toEqual([]);
    });

    it('never deletes a recovered identity, even if the local transaction fails', async () => {
      identity.verifyCredentials.mockResolvedValue({ subject: 'kc-orphan' });
      uow.failWith = new Error('db down');

      await expect(useCase.execute(new SignUpRequest(body))).rejects.toThrow('db down');
      expect(identity.deleteUser).not.toHaveBeenCalled();
    });

    it('does not try to recover on other provider errors', async () => {
      identity.createUser.mockRejectedValue(new PasswordRejectedException('weak'));
      await expect(useCase.execute(new SignUpRequest(body))).rejects.toBeInstanceOf(PasswordRejectedException);
      expect(identity.verifyCredentials).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['short password', { password: 'Abc123' }],
    ['password without digit', { password: 'onlyletters' }],
    ['invalid email', { email: 'ana' }],
    ['blank first name', { firstName: '  ' }],
  ])('rejects %s before any side effect', (_, override) => {
    expect(() => new SignUpRequest({ ...body, ...override })).toThrow(BadRequestException);
  });
});
