import { describe, expect, it, vi } from 'vitest';
import type { ProvisionWalletUseCase } from '../usecases/ProvisionWalletUseCase.js';
import { UserRegisteredHandler } from './UserRegisteredHandler.js';

const event = (payload: unknown) => ({ id: 'e1', type: 'identity.user_registered', payload, occurredOn: new Date() });

describe('UserRegisteredHandler', () => {
  it('listens to identity.user_registered and provisions the wallet of that user', async () => {
    const provision = { execute: vi.fn().mockResolvedValue(undefined) };
    const handler = new UserRegisteredHandler(provision as unknown as ProvisionWalletUseCase);

    await handler.handle(event({ userId: '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f', email: 'ana@gac.dev' }));

    expect(handler.eventType).toBe('identity.user_registered');
    expect(provision.execute).toHaveBeenCalledWith(expect.objectContaining({ props: { userId: '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f' } }));
  });

  it('fails on a payload without a valid userId, so the event is retried and visible', async () => {
    const provision = { execute: vi.fn() };
    const handler = new UserRegisteredHandler(provision as unknown as ProvisionWalletUseCase);
    await expect(handler.handle(event({ email: 'ana@gac.dev' }))).rejects.toThrow();
    expect(provision.execute).not.toHaveBeenCalled();
  });
});
