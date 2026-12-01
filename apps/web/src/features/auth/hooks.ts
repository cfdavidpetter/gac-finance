'use client';

import type { SignInBody, SignUpBody, UserResponse } from '@gac/contracts';
import { useMutation } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { type ApiError, postJson } from '@/lib/http';
import { safeNextPath } from '@/lib/safe-redirect';

export function useSignIn(next: string | null) {
  const router = useRouter();
  return useMutation<UserResponse, ApiError, SignInBody>({
    mutationFn: (body) => postJson<UserResponse>('/api/auth/signin', body),
    onSuccess: () => {
      router.replace(safeNextPath(next));
      router.refresh();
    },
  });
}

export function useSignUp() {
  const router = useRouter();
  return useMutation<UserResponse, ApiError, SignUpBody>({
    mutationFn: (body) => postJson<UserResponse>('/api/auth/signup', body),
    onSuccess: () => {
      router.replace(safeNextPath(null));
      router.refresh();
    },
  });
}

export function useSignOut() {
  const router = useRouter();
  return useMutation<void, ApiError, void>({
    mutationFn: () => postJson<void>('/api/auth/signout'),
    // The BFF clears the cookies even when Keycloak fails, so leave in both cases.
    onSettled: () => {
      router.replace('/signin');
      router.refresh();
    },
  });
}
