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
const operation = (status: string, amountCents = '10000') => ({
  id: 'op1',
  type: 'DEPOSIT',
  status,
  amountCents,
  currency: 'BRL',
  createdAt: '2026-12-01T12:00:00.000Z',
});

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

describe('DepositDialog', () => {
  async function openDialog(...replies: Parameters<ReturnType<typeof fakeFetch>['reply']>) {
    const bff = fakeFetch().reply({ status: 200, body: active('0') }, ...replies);
    const rendered = renderWithProviders(<BalanceCard />);
    await rendered.user.click(await screen.findByRole('button', { name: 'Depositar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Depositar' });
    return { bff, dialog, ...rendered };
  }

  it('masks the amount as BRL while typing digits', async () => {
    const { dialog, user } = await openDialog();
    const input = within(dialog).getByLabelText('Valor');

    expect(input).toHaveValue('0,00');
    await user.type(input, '1');
    expect(input).toHaveValue('0,01');
    await user.type(input, '23456');
    expect(input).toHaveValue('1.234,56');
    await user.type(input, '{Backspace}');
    expect(input).toHaveValue('123,45');
  });

  it.each([
    ['below the minimum', '99', 'O valor mínimo é R$ 1,00.'],
    ['above the maximum', '5000001', 'O valor máximo é R$ 50.000,00.'],
  ])('refuses an amount %s without calling the BFF', async (_, digits, message) => {
    const { bff, dialog, user } = await openDialog();

    await user.type(within(dialog).getByLabelText('Valor'), digits);
    await user.click(within(dialog).getByRole('button', { name: 'Depositar' }));

    expect(await within(dialog).findByText(message)).toBeInTheDocument();
    expect(bff.calls).toHaveLength(1);
  });

  it('deposits with an Idempotency-Key, closes, confirms and refreshes the balance', async () => {
    const { bff, dialog, user } = await openDialog({ status: 201, body: operation('POSTED') }, { status: 200, body: active('10000') });

    await user.type(within(dialog).getByLabelText('Valor'), '10000');
    await user.click(within(dialog).getByRole('button', { name: 'Depositar' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('Depósito de R$ 100,00 realizado.');
    expect(await within(balanceRegion()).findByText('R$ 100,00')).toBeInTheDocument();
    expect(bff.calls[1]).toMatchObject({ url: '/api/wallet/deposits', method: 'POST', body: { amountCents: '10000' } });
    expect(bff.calls[1]?.headers['idempotency-key']).toMatch(/^[0-9a-f]{32}$/);
  });

  it('after a failure, retrying the same amount reuses the key; another amount is a new key', async () => {
    // Each failed POST is followed by the balance refresh (GET).
    const failed = { status: 503, body: envelope(503, 'API_UNAVAILABLE') };
    const balance = { status: 200, body: active('0') };
    const { bff, dialog, user } = await openDialog(failed, balance, failed, balance, failed, balance);
    const input = within(dialog).getByLabelText('Valor');
    const submit = within(dialog).getByRole('button', { name: 'Depositar' });

    await user.type(input, '10000');
    await user.click(submit);
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Serviço indisponível no momento.');
    await user.click(submit);
    await waitFor(() => expect(bff.calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    await user.type(input, '{Backspace}');
    await user.click(submit);
    await waitFor(() => expect(bff.calls.filter((c) => c.method === 'POST')).toHaveLength(3));

    const [first, retry, other] = bff.calls.filter((c) => c.method === 'POST').map((c) => c.headers['idempotency-key']);
    expect(retry).toBe(first);
    expect(other).not.toBe(first);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('retries a PENDING deposit with the same key until it settles', async () => {
    const { bff, dialog, user } = await openDialog(
      { status: 202, body: operation('PENDING') },
      { status: 201, body: operation('POSTED') },
      { status: 200, body: active('10000') },
    );

    await user.type(within(dialog).getByLabelText('Valor'), '10000');
    await user.click(within(dialog).getByRole('button', { name: 'Depositar' }));

    await waitFor(() => expect(toast.success).toHaveBeenCalled(), { timeout: 4000 });
    const keys = bff.calls.filter((c) => c.method === 'POST').map((c) => c.headers['idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('says the deposit is processing when it is still PENDING after the retries', async () => {
    const pending = { status: 202, body: operation('PENDING') };
    const { dialog, user } = await openDialog(pending, pending, pending, pending, { status: 200, body: active('0') });

    await user.type(within(dialog).getByLabelText('Valor'), '10000');
    await user.click(within(dialog).getByRole('button', { name: 'Depositar' }));

    expect(within(dialog).getByRole('button', { name: 'Depositando…' })).toBeDisabled();
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('Depósito em processamento. O saldo atualiza em instantes.'), { timeout: 8000 });
  }, 10_000);

  it('cancel closes and clears the form', async () => {
    const { dialog, user } = await openDialog();
    await user.type(within(dialog).getByLabelText('Valor'), '500');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Depositar' }));
    expect(within(await screen.findByRole('dialog')).getByLabelText('Valor')).toHaveValue('0,00');
  });
});
