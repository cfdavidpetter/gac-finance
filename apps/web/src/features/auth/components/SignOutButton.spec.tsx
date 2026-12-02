import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { SignOutButton } from './SignOutButton';

const router = { replace: vi.fn(), refresh: vi.fn() };
let searchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

beforeEach(() => {
  router.replace.mockReset();
  router.refresh.mockReset();
  searchParams = new URLSearchParams();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SignOutButton', () => {
  it('signs out through the BFF and goes to /signin', async () => {
    const bff = fakeFetch().reply({ status: 204 });
    const { user: u } = renderWithProviders(<SignOutButton />);

    await u.click(screen.getByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin'));
    expect(bff.calls[0]).toMatchObject({ url: '/api/auth/signout', method: 'POST' });
  });

  it('goes to /signin even if the BFF fails', async () => {
    fakeFetch().reply({ status: 503, body: envelope(503, 'API_UNAVAILABLE') });
    const { user: u } = renderWithProviders(<SignOutButton />);
    await u.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin'));
  });
});
