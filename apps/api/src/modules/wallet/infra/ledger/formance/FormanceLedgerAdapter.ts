import { Logger } from '@nestjs/common';
import type { LedgerConfig } from '../../../../../shared/infra/config/AppConfig.js';
import type { HttpClient, HttpResponse } from '../../../../../shared/infra/http/HttpClient.js';
import { LedgerUnavailableException } from '../../../app/exceptions/index.js';
import {
  INSUFFICIENT_FUNDS,
  type LedgerAccountProvisioner,
  type LedgerBalanceReader,
  type LedgerPostResult,
  type LedgerRevertRequest,
  type LedgerTransactionRequest,
  type LedgerTransactionWriter,
} from '../../../app/ports/Ledger.js';
import type { LedgerAccountRef } from '../../../domain/vo/LedgerAccountRef.js';
import { type Currency, Money } from '../../../domain/vo/Money.js';

type FormanceError = { errorCode?: string; errorMessage?: string };
type FormanceTransaction = { id: number; reference?: string };
type FormanceAccount = { address: string; volumes?: Record<string, { balance: number }> };

/** Formance marks the reversing transaction with the id of the one it reverts. */
const REVERTS_METADATA = 'com.formance.spec/state/reverts';

/** Formance assets carry the precision: BRL/2 = cents. */
const ASSETS: Record<Currency, string> = { BRL: 'BRL/2' };

/** Formance Ledger v2 (HTTP API). */
export class FormanceLedgerAdapter implements LedgerAccountProvisioner, LedgerTransactionWriter, LedgerBalanceReader {
  private readonly logger = new Logger(FormanceLedgerAdapter.name);
  private readonly base: string;

  constructor(
    private readonly http: HttpClient,
    config: LedgerConfig,
  ) {
    this.base = `${config.url}/v2/${config.name}`;
  }

  static address(account: LedgerAccountRef): string {
    switch (account.kind) {
      case 'USER_WALLET':
        return `users:${account.ownerId}:wallet`;
      case 'EXTERNAL_FUNDING':
        return 'world';
    }
  }

  /** Formance creates accounts on first use; writing the metadata makes the account exist right away. */
  async provision(account: LedgerAccountRef, metadata: Record<string, string>): Promise<void> {
    const res = await this.send('POST', `/accounts/${encodeURIComponent(FormanceLedgerAdapter.address(account))}/metadata`, metadata);
    if (res?.status !== 204) {
      this.logger.error({ msg: 'ledger account provisioning failed', status: res?.status, body: res?.body });
      throw new LedgerUnavailableException();
    }
  }

  async post(transaction: LedgerTransactionRequest): Promise<LedgerPostResult> {
    // Formance takes amounts as JSON numbers: beyond 2^53 a number would silently lose cents.
    if (transaction.postings.some((p) => !Number.isSafeInteger(Number(p.amount.cents)))) {
      return { kind: 'rejected', code: 'AMOUNT_TOO_LARGE', message: 'amount is too large for the ledger API' };
    }

    const res = await this.send<{ data?: FormanceTransaction } & FormanceError>('POST', '/transactions', {
      reference: transaction.reference,
      metadata: transaction.metadata,
      postings: transaction.postings.map((p) => ({
        source: FormanceLedgerAdapter.address(p.from),
        destination: FormanceLedgerAdapter.address(p.to),
        amount: Number(p.amount.cents),
        asset: ASSETS[p.amount.currency],
      })),
    });

    if (!res) return { kind: 'unknown', reason: 'no response from the ledger' };
    if (res.status === 200 && typeof res.body?.data?.id === 'number') return { kind: 'posted', ledgerTransactionId: String(res.body.data.id) };
    // Same reference already posted (a retry, or a concurrent request): the money moved exactly once.
    if (res.status === 409 && res.body?.errorCode === 'CONFLICT') return this.findByReference(transaction.reference);
    if (res.status === 400) {
      const code = res.body?.errorCode === 'INSUFFICIENT_FUND' ? INSUFFICIENT_FUNDS : (res.body?.errorCode ?? 'UNKNOWN');
      return { kind: 'rejected', code, message: res.body?.errorMessage ?? 'rejected by the ledger' };
    }
    // 5xx, unknown ledger (configuration), or an unexpected body: nothing proves the transaction does not exist.
    return { kind: 'unknown', reason: `HTTP ${res.status} ${res.body?.errorCode ?? ''}`.trim() };
  }

  /** Formance's own revert: the original is marked `reverted` and can never be reverted twice. */
  async revert(request: LedgerRevertRequest): Promise<LedgerPostResult> {
    const id = encodeURIComponent(request.ledgerTransactionId);
    const res = await this.send<{ data?: FormanceTransaction } & FormanceError>('POST', `/transactions/${id}/revert?force=${request.force}`);

    if (!res) return { kind: 'unknown', reason: 'no response from the ledger' };
    if (res.status === 201 && typeof res.body?.data?.id === 'number') return { kind: 'posted', ledgerTransactionId: String(res.body.data.id) };
    // Reverted before (a retry after an ambiguous answer): answer the reversing transaction, nothing moved now.
    if (res.status === 400 && res.body?.errorCode === 'ALREADY_REVERT') return this.findReversalOf(request.ledgerTransactionId);
    if (res.status === 400 || (res.status === 404 && res.body?.errorCode === 'NOT_FOUND')) {
      const code = res.body?.errorCode === 'INSUFFICIENT_FUND' ? INSUFFICIENT_FUNDS : (res.body?.errorCode ?? 'UNKNOWN');
      return { kind: 'rejected', code, message: res.body?.errorMessage ?? 'rejected by the ledger' };
    }
    return { kind: 'unknown', reason: `HTTP ${res.status} ${res.body?.errorCode ?? ''}`.trim() };
  }

  async balanceOf(account: LedgerAccountRef, currency: Currency): Promise<Money> {
    const res = await this.send<{ data?: FormanceAccount } & FormanceError>(
      'GET',
      `/accounts/${encodeURIComponent(FormanceLedgerAdapter.address(account))}?expand=volumes`,
    );
    // Never used yet. LEDGER_NOT_FOUND is a configuration problem, not an empty account.
    if (res?.status === 404 && res.body?.errorCode === 'NOT_FOUND') return Money.zero(currency);
    if (res?.status !== 200 || !res.body?.data) throw new LedgerUnavailableException();

    const balance = res.body.data.volumes?.[ASSETS[currency]]?.balance ?? 0;
    return Money.of(balance, currency);
  }

  private async findByReference(reference: string): Promise<LedgerPostResult> {
    const query = encodeURIComponent(JSON.stringify({ $match: { reference } }));
    const res = await this.send<{ cursor?: { data?: FormanceTransaction[] } }>('GET', `/transactions?pageSize=1&query=${query}`);
    const found = res?.status === 200 ? res.body?.cursor?.data?.[0] : undefined;
    if (found) return { kind: 'posted', ledgerTransactionId: String(found.id) };
    return { kind: 'unknown', reason: `reference ${reference} conflicted but could not be read back` };
  }

  private async findReversalOf(ledgerTransactionId: string): Promise<LedgerPostResult> {
    const query = encodeURIComponent(JSON.stringify({ $match: { [`metadata[${REVERTS_METADATA}]`]: ledgerTransactionId } }));
    const res = await this.send<{ cursor?: { data?: FormanceTransaction[] } }>('GET', `/transactions?pageSize=1&query=${query}`);
    const found = res?.status === 200 ? res.body?.cursor?.data?.[0] : undefined;
    if (found) return { kind: 'posted', ledgerTransactionId: String(found.id) };
    return { kind: 'unknown', reason: `transaction ${ledgerTransactionId} is reverted but its reversal could not be read back` };
  }

  /** Null when there is no HTTP response at all (network error, timeout). */
  private async send<T>(method: 'GET' | 'POST', path: string, json?: unknown): Promise<HttpResponse<T> | null> {
    try {
      return await this.http.send<T>({ method, url: `${this.base}${path}`, json });
    } catch (error) {
      this.logger.warn({ msg: 'ledger unreachable', path, error: error instanceof Error ? error.message : String(error) });
      return null;
    }
  }
}
