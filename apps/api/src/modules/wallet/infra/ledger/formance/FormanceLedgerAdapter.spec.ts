import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { type HttpClient, type HttpRequest, HttpTransportError } from '../../../../../shared/infra/http/HttpClient.js';
import { LedgerUnavailableException } from '../../../app/exceptions/index.js';
import { LedgerAccountRef } from '../../../domain/vo/LedgerAccountRef.js';
import { Money } from '../../../domain/vo/Money.js';
import { FormanceLedgerAdapter } from './FormanceLedgerAdapter.js';

type Reply = { status: number; body?: unknown } | Error;

function fakeHttp(...replies: Reply[]) {
  const requests: HttpRequest[] = [];
  const http = {
    send: vi.fn(async (request: HttpRequest) => {
      requests.push(request);
      const next = replies.shift();
      if (!next) throw new Error(`unexpected ${request.method} ${request.url}`);
      if (next instanceof Error) throw next;
      return { status: next.status, headers: new Headers(), body: next.body };
    }),
  } as unknown as HttpClient;
  return { http, requests };
}

const config = { url: 'http://ledger:3068', name: 'gac-finance' };
const walletId = randomUUID();
const wallet = LedgerAccountRef.userWallet(walletId);
const address = `users:${walletId}:wallet`;
const deposit = {
  reference: 'op:1',
  postings: [{ from: LedgerAccountRef.externalFunding(), to: wallet, amount: Money.of(10_050) }],
  metadata: { operationId: '1' },
};

describe('FormanceLedgerAdapter', () => {
  it('maps accounts to Formance addresses', () => {
    expect(FormanceLedgerAdapter.address(wallet)).toBe(address);
    expect(FormanceLedgerAdapter.address(LedgerAccountRef.externalFunding())).toBe('world');
  });

  describe('post', () => {
    it('sends postings in cents (BRL/2) with the reference and answers posted', async () => {
      const { http, requests } = fakeHttp({ status: 200, body: { data: { id: 7, reference: 'op:1' } } });

      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toEqual({ kind: 'posted', ledgerTransactionId: '7' });
      expect(requests[0]).toEqual({
        method: 'POST',
        url: 'http://ledger:3068/v2/gac-finance/transactions',
        json: {
          reference: 'op:1',
          metadata: { operationId: '1' },
          postings: [{ source: 'world', destination: address, amount: 10050, asset: 'BRL/2' }],
        },
      });
    });

    it('a duplicate reference reads the existing transaction back: posted, not an error', async () => {
      const { http, requests } = fakeHttp(
        { status: 409, body: { errorCode: 'CONFLICT', errorMessage: 'duplicate reference "op:1"' } },
        { status: 200, body: { cursor: { data: [{ id: 3, reference: 'op:1' }] } } },
      );

      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toEqual({ kind: 'posted', ledgerTransactionId: '3' });
      expect(requests[1]?.method).toBe('GET');
      expect(decodeURIComponent(requests[1]!.url)).toContain('query={"$match":{"reference":"op:1"}}');
    });

    it('a duplicate reference that cannot be read back is unknown', async () => {
      const { http } = fakeHttp({ status: 409, body: { errorCode: 'CONFLICT' } }, { status: 500 });
      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toMatchObject({ kind: 'unknown' });
    });

    it("a 400 is a definitive refusal; Formance's INSUFFICIENT_FUND becomes the port's INSUFFICIENT_FUNDS", async () => {
      const { http } = fakeHttp({ status: 400, body: { errorCode: 'INSUFFICIENT_FUND', errorMessage: 'insufficient funds' } });
      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toEqual({
        kind: 'rejected',
        code: 'INSUFFICIENT_FUNDS',
        message: 'insufficient funds',
      });
    });

    it('other 400 codes pass through unchanged', async () => {
      const { http } = fakeHttp({ status: 400, body: { errorCode: 'VALIDATION', errorMessage: 'bad posting' } });
      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toMatchObject({ kind: 'rejected', code: 'VALIDATION' });
    });

    it.each([
      ['a 5xx', { status: 503, body: { errorCode: 'INTERNAL' } }],
      ['an unknown ledger', { status: 404, body: { errorCode: 'LEDGER_NOT_FOUND' } }],
      ['a 200 without id', { status: 200, body: { data: {} } }],
      ['a timeout', new HttpTransportError('http://ledger', new Error('timeout'))],
    ])('%s is unknown: the transaction may exist', async (_, reply) => {
      const { http } = fakeHttp(reply);
      expect(await new FormanceLedgerAdapter(http, config).post(deposit)).toMatchObject({ kind: 'unknown' });
    });

    it('refuses, without calling the ledger, an amount a JSON number cannot hold exactly', async () => {
      const { http } = fakeHttp();
      const huge = { ...deposit, postings: [{ ...deposit.postings[0]!, amount: Money.of('9007199254740993') }] };
      expect(await new FormanceLedgerAdapter(http, config).post(huge)).toMatchObject({ kind: 'rejected', code: 'AMOUNT_TOO_LARGE' });
      expect(http.send).not.toHaveBeenCalled();
    });
  });

  describe('revert', () => {
    const revert = (http: HttpClient, force = false) => new FormanceLedgerAdapter(http, config).revert({ ledgerTransactionId: '42', force });

    it("uses Formance's revert, passing force, and answers the new transaction", async () => {
      const { http, requests } = fakeHttp({ status: 201, body: { data: { id: 43 } } });

      expect(await revert(http, true)).toEqual({ kind: 'posted', ledgerTransactionId: '43' });
      expect(requests[0]).toEqual({
        method: 'POST',
        url: 'http://ledger:3068/v2/gac-finance/transactions/42/revert?force=true',
        json: undefined,
      });
    });

    it('reverted before (a retry): finds the reversing transaction by its metadata, posted', async () => {
      const { http, requests } = fakeHttp(
        { status: 400, body: { errorCode: 'ALREADY_REVERT', errorMessage: 'already reverted, id: 42' } },
        { status: 200, body: { cursor: { data: [{ id: 43 }] } } },
      );

      expect(await revert(http)).toEqual({ kind: 'posted', ledgerTransactionId: '43' });
      const query = JSON.parse(decodeURIComponent(new URL(requests[1]!.url).searchParams.get('query')!));
      expect(query).toEqual({ $match: { 'metadata[com.formance.spec/state/reverts]': '42' } });
    });

    it('reverted before but the reversal cannot be read back is unknown', async () => {
      const { http } = fakeHttp({ status: 400, body: { errorCode: 'ALREADY_REVERT' } }, { status: 200, body: { cursor: { data: [] } } });
      expect((await revert(http)).kind).toBe('unknown');
    });

    it("INSUFFICIENT_FUND becomes the port's INSUFFICIENT_FUNDS", async () => {
      const { http } = fakeHttp({ status: 400, body: { errorCode: 'INSUFFICIENT_FUND', errorMessage: 'insufficient fund' } });
      expect(await revert(http)).toEqual({ kind: 'rejected', code: 'INSUFFICIENT_FUNDS', message: 'insufficient fund' });
    });

    it('an unknown transaction is a refusal; an unknown ledger, a 5xx or no answer are unknown', async () => {
      expect(await revert(fakeHttp({ status: 404, body: { errorCode: 'NOT_FOUND' } }).http)).toMatchObject({
        kind: 'rejected',
        code: 'NOT_FOUND',
      });
      expect((await revert(fakeHttp({ status: 404, body: { errorCode: 'LEDGER_NOT_FOUND' } }).http)).kind).toBe('unknown');
      expect((await revert(fakeHttp({ status: 503 }).http)).kind).toBe('unknown');
      expect((await revert(fakeHttp(new HttpTransportError('http://ledger', new Error('timeout'))).http)).kind).toBe('unknown');
    });
  });

  describe('balanceOf', () => {
    it('reads the BRL/2 volume of the account', async () => {
      const { http, requests } = fakeHttp({ status: 200, body: { data: { address, volumes: { 'BRL/2': { input: 500, output: 0, balance: 500 } } } } });
      expect((await new FormanceLedgerAdapter(http, config).balanceOf(wallet, 'BRL')).cents).toBe(500n);
      expect(requests[0]?.url).toBe(`http://ledger:3068/v2/gac-finance/accounts/${encodeURIComponent(address)}?expand=volumes`);
    });

    it('is zero for an account without volumes or never used', async () => {
      const { http } = fakeHttp({ status: 200, body: { data: { address } } }, { status: 404, body: { errorCode: 'NOT_FOUND' } });
      const adapter = new FormanceLedgerAdapter(http, config);
      expect((await adapter.balanceOf(wallet, 'BRL')).cents).toBe(0n);
      expect((await adapter.balanceOf(wallet, 'BRL')).cents).toBe(0n);
    });

    it.each([
      ['an unknown ledger', { status: 404, body: { errorCode: 'LEDGER_NOT_FOUND' } }],
      ['a 5xx', { status: 500 }],
      ['a timeout', new HttpTransportError('http://ledger', new Error('timeout'))],
    ])('throws LedgerUnavailable on %s', async (_, reply) => {
      const { http } = fakeHttp(reply);
      await expect(new FormanceLedgerAdapter(http, config).balanceOf(wallet, 'BRL')).rejects.toBeInstanceOf(LedgerUnavailableException);
    });
  });

  describe('provision', () => {
    it('writes the account metadata', async () => {
      const { http, requests } = fakeHttp({ status: 204 });
      await new FormanceLedgerAdapter(http, config).provision(wallet, { walletId });
      expect(requests[0]).toMatchObject({
        method: 'POST',
        url: `http://ledger:3068/v2/gac-finance/accounts/${encodeURIComponent(address)}/metadata`,
        json: { walletId },
      });
    });

    it.each([[{ status: 404, body: { errorCode: 'LEDGER_NOT_FOUND' } }], [new HttpTransportError('http://ledger', new Error('down'))]])(
      'throws LedgerUnavailable when it fails (%#)',
      async (reply) => {
        const { http } = fakeHttp(reply);
        await expect(new FormanceLedgerAdapter(http, config).provision(wallet, {})).rejects.toBeInstanceOf(LedgerUnavailableException);
      },
    );
  });
});
