import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryWalletDb } from '../../../../../test/fakes/wallet-db.js';
import { LedgerAccountRef } from '../../domain/vo/LedgerAccountRef.js';
import { Money } from '../../domain/vo/Money.js';
import { InMemoryLedger } from '../../infra/ledger/in-memory/InMemoryLedger.js';
import { GetWalletRequest, ProvisionWalletRequest } from '../dtos/inputs.js';
import { LedgerUnavailableException, WalletNotFoundException } from '../exceptions/index.js';
import { GetWalletUseCase } from './GetWalletUseCase.js';
import { ProvisionWalletUseCase } from './ProvisionWalletUseCase.js';

const userId = '8f9a3c5e-4b1d-4e2a-9c7b-1a2b3c4d5e6f';
const clock = { now: () => new Date('2026-12-01T12:00:00Z') };

describe('GetWalletUseCase', () => {
  let db: InMemoryWalletDb;
  let ledger: InMemoryLedger;
  let useCase: GetWalletUseCase;
  const get = () => useCase.execute(new GetWalletRequest({ userId }));

  beforeEach(() => {
    db = new InMemoryWalletDb();
    ledger = new InMemoryLedger();
    useCase = new GetWalletUseCase(db, ledger);
  });

  it('returns the balance from the ledger, as a string of cents', async () => {
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId }));
    const wallet = (await db.findByUserId(userId))!;
    await ledger.post({
      reference: 'op:x',
      postings: [{ from: LedgerAccountRef.externalFunding(), to: wallet.ledgerAccount, amount: Money.of(12_345) }],
      metadata: {},
    });

    await expect(get()).resolves.toEqual({ id: wallet.id.value, status: 'ACTIVE', currency: 'BRL', balanceCents: '12345' });
  });

  it('has no balance while the wallet is PROVISIONING, without calling the ledger', async () => {
    ledger.unavailable = true;
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId })).catch(() => undefined);

    await expect(get()).resolves.toMatchObject({ status: 'PROVISIONING', balanceCents: null });
  });

  it('answers WALLET_NOT_FOUND before the wallet exists', async () => {
    await expect(get()).rejects.toBeInstanceOf(WalletNotFoundException);
  });

  it('answers LEDGER_UNAVAILABLE when the balance cannot be read', async () => {
    await new ProvisionWalletUseCase(db, db, ledger, clock).execute(new ProvisionWalletRequest({ userId }));
    ledger.unavailable = true;
    await expect(get()).rejects.toBeInstanceOf(LedgerUnavailableException);
  });
});
