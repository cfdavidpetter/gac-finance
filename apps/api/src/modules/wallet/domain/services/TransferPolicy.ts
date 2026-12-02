import { TransferLimits } from '@gac/contracts';
import type { Wallet } from '../aggregates/Wallet.js';
import { InsufficientBalanceException, InvalidAmountException, SelfTransferException } from '../exceptions/index.js';
import type { Money } from '../vo/Money.js';

/**
 * Who may send what to whom. The balance check here gives a fast, clear answer; the ledger checks again when
 * posting, which is what holds when two transfers race.
 */
export const TransferPolicy = {
  assertAllowed(input: { source: Wallet; destination: Wallet; amount: Money; availableBalance: Money }): void {
    const { source, destination, amount, availableBalance } = input;
    if (amount.cents < BigInt(TransferLimits.minCents) || amount.cents > BigInt(TransferLimits.maxCents)) {
      throw new InvalidAmountException(TransferLimits);
    }
    if (source.id.equals(destination.id)) throw new SelfTransferException();
    source.assertCanSend();
    destination.assertCanReceive();
    // A negative balance makes the shortfall bigger: it has to be covered first.
    if (availableBalance.cents < amount.cents) throw new InsufficientBalanceException(amount.cents - availableBalance.cents);
  },
};
