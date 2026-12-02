import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { BalanceCard } from './BalanceCard';

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const active = (balanceCents: string) => ({ id: 'w1', status: 'ACTIVE', currency: 'BRL', balanceCents });

function balanceRegion() {
  return screen.getByRole('region', { name: 'Saldo disponível' });
}

beforeEach(() => {
  router.replace.mockReset();
  toast.success.mockReset();
  toast.info.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BalanceCard', () => {
  it('shows the balance formatted in BRL', async () => {
    fakeFetch().reply({ status: 200, body: active('125000') });
    renderWithProviders(<BalanceCard />);

    expect(await within(balanceRegion()).findByText('R$ 1.250,00')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Depositar' })).toBeEnabled();
  });

  it('highlights a negative balance and says the next deposit covers it', async () => {
    fakeFetch().reply({ status: 200, body: active('-8000') });
    renderWithProviders(<BalanceCard />);

    expect(await screen.findByText('-R$ 80,00')).toHaveClass('text-destructive');
    expect(screen.getByText('Seu próximo depósito cobre esse valor.')).toBeInTheDocument();
  });

  it('while the wallet is being created, waits with deposits disabled and checks again until it is ready', async () => {
    const bff = fakeFetch().reply(
      { status: 404, body: envelope(404, 'WALLET_NOT_FOUND') },
      { status: 200, body: { id: 'w1', status: 'PROVISIONING', currency: 'BRL', balanceCents: null } },
      { status: 200, body: active('0') },
    );
    renderWithProviders(<BalanceCard />);

    expect(await screen.findByText('Preparando sua carteira…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Depositar' })).toBeDisabled();

    expect(await screen.findByText('R$ 0,00', {}, { timeout: 6000 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Depositar' })).toBeEnabled();
    expect(bff.calls).toHaveLength(3);
  }, 10_000);

  it('offers a retry when the balance cannot be loaded', async () => {
    fakeFetch().reply(
      { status: 503, body: envelope(503, 'LEDGER_UNAVAILABLE') },
      { status: 503, body: envelope(503, 'LEDGER_UNAVAILABLE') },
      { status: 200, body: active('100') },
    );
    const { user } = renderWithProviders(<BalanceCard />);

    // One automatic retry (after ~1s) happens before the error is shown.
    await user.click(await screen.findByRole('button', { name: 'Tentar novamente' }, { timeout: 3000 }));

    expect(await screen.findByText('R$ 1,00')).toBeInTheDocument();
  });

  it('sends the user to sign in when the session is over', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_REFRESH_TOKEN') });
    renderWithProviders(<BalanceCard />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin?next=%2Fhome'));
  });
});
