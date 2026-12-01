import type { EventHandler, PublishedEvent } from '@gac/core';
import { z } from 'zod';
import { ProvisionWalletRequest } from '../dtos/inputs.js';
import type { ProvisionWalletUseCase } from '../usecases/ProvisionWalletUseCase.js';

/** The part of identity.user_registered this module relies on. */
const PayloadSchema = z.object({ userId: z.uuid() });

/** Every new user gets a wallet. */
export class UserRegisteredHandler implements EventHandler {
  static readonly EVENT_TYPE = 'identity.user_registered';
  readonly eventType = UserRegisteredHandler.EVENT_TYPE;

  constructor(private readonly provisionWallet: ProvisionWalletUseCase) {}

  async handle(event: PublishedEvent): Promise<void> {
    const { userId } = PayloadSchema.parse(event.payload);
    await this.provisionWallet.execute(new ProvisionWalletRequest({ userId }));
  }
}
