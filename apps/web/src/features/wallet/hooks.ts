'use client';

import {
  type ActivityResponse,
  type DepositBody,
  ErrorCodes,
  type OperationResponse,
  type StatementResponse,
  type TransferBody,
  type UserSearchResponse,
  UserSearchLimits,
  type WalletResponse,
} from '@gac/contracts';
import {
  type InfiniteData,
  keepPreviousData,
  type QueryClient,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Day } from '@/lib/dates';
import { ApiError, getJson, postJson } from '@/lib/http';

export const walletKeys = {
  wallet: ['wallet'] as const,
  activity: ['wallet', 'activity'] as const,
  statement: (from: Day, to: Day) => ['wallet', 'statement', from, to] as const,
  userSearch: (query: string) => ['users', 'search', query] as const,
};

const SEARCH_DEBOUNCE_MS = 300;

const PROVISIONING_POLL_MS = 2000;
const PENDING_RETRY_MS = 1500;
const PENDING_RETRIES = 3;

/**
 * The signed-in user's wallet. `null` while it does not exist yet (it is created right after sign up);
 * while null or PROVISIONING it is fetched again every few seconds.
 */
export function useWallet() {
  return useQuery<WalletResponse | null, ApiError>({
    queryKey: walletKeys.wallet,
    queryFn: async () => {
      try {
        return await getJson<WalletResponse>('/api/wallet');
      } catch (error) {
        if (error instanceof ApiError && error.code === ErrorCodes.WALLET_NOT_FOUND) return null;
        throw error;
      }
    },
    refetchInterval: (query) => {
      const data = query.state.data;
      return data === null || data?.status === 'PROVISIONING' ? PROVISIONING_POLL_MS : false;
    },
    retry: (count, error) => error.status !== 401 && count < 1,
  });
}

/** The last operations of the wallet, newest first. */
export function useActivity() {
  return useQuery<ActivityResponse, ApiError>({
    queryKey: walletKeys.activity,
    queryFn: () => getJson<ActivityResponse>('/api/wallet/activity'),
    retry: (count, error) => error.status !== 401 && count < 1,
  });
}

/** The statement of a period, one page at a time ("Carregar mais" asks for the next). Off while `period` is null. */
export function useStatement(period: { from: Day; to: Day } | null) {
  return useInfiniteQuery<StatementResponse, ApiError, InfiniteData<StatementResponse>, readonly unknown[], string | null>({
    queryKey: walletKeys.statement(period?.from ?? '', period?.to ?? ''),
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ from: period!.from, to: period!.to });
      if (pageParam) query.set('cursor', pageParam);
      return getJson<StatementResponse>(`/api/wallet/statement?${query}`);
    },
    initialPageParam: null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: period !== null,
    retry: (count, error) => error.status !== 401 && count < 1,
  });
}

/** Downloads the CSV of a period with the file name the API gives it. */
export function useStatementExport() {
  return useMutation<void, ApiError, { from: Day; to: Day }>({
    mutationFn: async ({ from, to }) => {
      let response: Response;
      try {
        response = await fetch(`/api/wallet/statement/export?${new URLSearchParams({ from, to })}`);
      } catch {
        throw new ApiError(0, undefined, 'network error');
      }
      if (!response.ok) {
        const envelope = await response.json().catch(() => null);
        throw new ApiError(response.status, envelope?.errors?.[0]?.code, envelope?.errors?.[0]?.message ?? response.statusText);
      }
      const name = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? `extrato-${from}-a-${to}.csv`;
      saveFile(await response.blob(), name);
    },
  });
}

function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // Give the browser a moment to start the download before the URL goes away.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * People matching `text`, searched once the user stops typing. Nothing is asked below the minimum length;
 * while a new search runs, the previous results stay on screen.
 */
export function useUserSearch(text: string) {
  const query = useDebounced(text.trim(), SEARCH_DEBOUNCE_MS);
  const enabled = query.length >= UserSearchLimits.minQueryLength;
  const result = useQuery<UserSearchResponse, ApiError>({
    queryKey: walletKeys.userSearch(query),
    queryFn: () => getJson<UserSearchResponse>(`/api/users/search?q=${encodeURIComponent(query)}`),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: false,
  });
  return { ...result, enabled, settled: enabled && query === text.trim() && !result.isFetching };
}

/**
 * Deposits with an Idempotency-Key per intent: retrying the same amount after a failure reuses the key, so
 * it can never be credited twice; another amount is another intent. A PENDING answer is retried with the
 * same key a few times, which lets the API settle it.
 */
export function useDeposit() {
  return useOperation<DepositBody>(() => '/api/wallet/deposits');
}

/** Same guarantees as useDeposit: the intent is the whole body (recipient, amount and message). */
export function useTransfer() {
  return useOperation<TransferBody>(() => '/api/wallet/transfers');
}

/** Gives back a deposit or transfer. Same guarantees as useDeposit: the intent is the operation reversed. */
export function useReversal() {
  return useOperation<{ operationId: string }>(
    ({ operationId }) => `/api/wallet/operations/${encodeURIComponent(operationId)}/reversal`,
    () => ({}),
  );
}

function useOperation<TBody extends object>(urlFor: (body: TBody) => string, payload: (body: TBody) => object = (body) => body) {
  const queryClient = useQueryClient();
  const intent = useRef<{ key: string; body: string } | null>(null);

  return useMutation<OperationResponse, ApiError, TBody>({
    mutationFn: async (input) => {
      const url = urlFor(input);
      const body = payload(input);
      const fingerprint = JSON.stringify(input);
      if (intent.current?.body !== fingerprint) intent.current = { key: newIdempotencyKey(), body: fingerprint };
      const headers = { 'Idempotency-Key': intent.current.key };

      let operation = await postJson<OperationResponse>(url, body, headers);
      for (let i = 0; operation.status === 'PENDING' && i < PENDING_RETRIES; i++) {
        await new Promise((resolve) => setTimeout(resolve, PENDING_RETRY_MS));
        operation = await postJson<OperationResponse>(url, body, headers);
      }
      return operation;
    },
    onSuccess: () => {
      intent.current = null;
    },
    // Not awaited: the dialog closes right away and the balance refreshes behind it.
    onSettled: () => refreshWallet(queryClient),
  });
}

/** The prefix also refreshes the activity: balance and activity change together. */
function refreshWallet(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: walletKeys.wallet });
}

function useDebounced<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/** The BFF answers 401 only when the session cannot be renewed: go sign in again, then come back. */
export function useRedirectOnExpiredSession(error: ApiError | null, returnTo = '/home') {
  const router = useRouter();
  useEffect(() => {
    if (error?.status === 401) router.replace(`/signin?next=${encodeURIComponent(returnTo)}`);
  }, [error, router, returnTo]);
}

/** crypto.randomUUID only exists in secure contexts; getRandomValues works on plain http too (e.g. a LAN IP). */
function newIdempotencyKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
