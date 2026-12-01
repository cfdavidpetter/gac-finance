'use client';

import { type DepositBody, ErrorCodes, type OperationResponse, type WalletResponse } from '@gac/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { ApiError, getJson, postJson } from '@/lib/http';

export const walletKeys = { wallet: ['wallet'] as const };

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

/**
 * Deposits with an Idempotency-Key per intent: retrying the same amount after a failure reuses the key, so
 * it can never be credited twice; another amount is another intent. A PENDING answer is retried with the
 * same key a few times, which lets the API settle it.
 */
export function useDeposit() {
  const queryClient = useQueryClient();
  const intent = useRef<{ key: string; amountCents: string } | null>(null);

  return useMutation<OperationResponse, ApiError, DepositBody>({
    mutationFn: async (body) => {
      if (intent.current?.amountCents !== body.amountCents) intent.current = { key: newIdempotencyKey(), amountCents: body.amountCents };
      const headers = { 'Idempotency-Key': intent.current.key };

      let operation = await postJson<OperationResponse>('/api/wallet/deposits', body, headers);
      for (let i = 0; operation.status === 'PENDING' && i < PENDING_RETRIES; i++) {
        await new Promise((resolve) => setTimeout(resolve, PENDING_RETRY_MS));
        operation = await postJson<OperationResponse>('/api/wallet/deposits', body, headers);
      }
      return operation;
    },
    onSuccess: () => {
      intent.current = null;
    },
    // Not awaited: the dialog closes right away and the balance refreshes behind it.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: walletKeys.wallet });
    },
  });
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
