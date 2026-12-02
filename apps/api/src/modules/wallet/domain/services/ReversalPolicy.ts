import { InvalidValueException } from '@gac/core';
import { ReversalLimits } from '@gac/contracts';
import type { Operation } from '../aggregates/Operation.js';
import type { Wallet } from '../aggregates/Wallet.js';
import { OperationNotReversibleException, ReversalNotCoveredException } from '../exceptions/index.js';
import type { Money } from '../vo/Money.js';

/**
 * When an operation can be given back, and by whom.
 *
 * - OWNER: who made it (the sender of a transfer, the owner of a deposit). Only while the money is still where it
 *   went: a reversal by the owner never takes a wallet below zero. The ledger checks again when posting.
 * - OPERATOR: someone with the wallet-operator role, for inconsistencies. Always goes through, even when the money
 *   was spent: that wallet goes negative and the next deposit covers it. A reason is required.
 */
export type ReversalRequester =
  | {
      by: 'OWNER';
      userId: string;
      /** The wallet the money comes back from (the transfer's recipient, or the deposit's own wallet). */
      giver: Wallet;
      /** The wallet the money goes back to. Null for a deposit: it leaves to external funding. */
      receiver: Wallet | null;
      /** The giver's balance, read from the ledger just before. */
      giverBalance: Money;
    }
  | { by: 'OPERATOR'; userId: string; reason: string };

export const ReversalPolicy = {
  assertReversible(original: Operation): void {
    if (original.type === 'REVERSAL') throw new OperationNotReversibleException('a reversal is final');
    if (original.status !== 'POSTED') throw new OperationNotReversibleException(`it is ${original.status}, no money moved`);
  },

  /** Answers the reason to record, null when there is none. */
  assertAllowed(original: Operation, requester: ReversalRequester): string | null {
    ReversalPolicy.assertReversible(original);

    if (requester.by === 'OPERATOR') {
      const reason = requester.reason.trim();
      if (reason.length < ReversalLimits.reasonMinLength || reason.length > ReversalLimits.reasonMaxLength) {
        throw new InvalidValueException(
          `reason must have between ${ReversalLimits.reasonMinLength} and ${ReversalLimits.reasonMaxLength} characters`,
        );
      }
      return reason;
    }

    const { userId, giver, receiver, giverBalance } = requester;
    if (original.initiatedBy !== userId) throw new InvalidValueException('only who made an operation may reverse it');
    if (giver.id.value !== original.destinationWalletId || (receiver?.id.value ?? null) !== original.sourceWalletId) {
      throw new InvalidValueException('the wallets do not match the operation');
    }
    giver.assertCanSend();
    receiver?.assertCanReceive();
    if (giverBalance.cents < original.amount.cents) throw new ReversalNotCoveredException();
    return null;
  },
};
