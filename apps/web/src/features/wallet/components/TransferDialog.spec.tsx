import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { BalanceCard } from './BalanceCard';

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const active = (balanceCents: string) => ({ status: 200, body: { id: 'w1', status: 'ACTIVE', currency: 'BRL', balanceCents } });
const maria = { id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f', name: 'Maria Souza', maskedEmail: 'ma•••@gmail.com' };
const mariana = { id: '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a', name: 'Mariana Souto', maskedEmail: 'mo•••@empresa.com' };
const found = (...items: unknown[]) => ({ status: 200, body: { items } });
const posted = (amountCents: string, status = 'POSTED') => ({
  status: status === 'PENDING' ? 202 : 201,
  body: { id: 'op1', type: 'TRANSFER', status, amountCents, currency: 'BRL', createdAt: '2026-12-01T12:00:00.000Z' },
});

beforeEach(() => {
  toast.success.mockReset();
  toast.info.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function openTransfer(balanceCents: string, ...replies: Parameters<ReturnType<typeof fakeFetch>['reply']>) {
  const bff = fakeFetch().reply(active(balanceCents), ...replies);
  const rendered = renderWithProviders(<BalanceCard />);
  await rendered.user.click(await screen.findByRole('button', { name: 'Transferir' }));
  const dialog = await screen.findByRole('dialog', { name: 'Transferir' });
  return { bff, dialog, ...rendered };
}

/** Searches, picks Maria and lands on the amount step. */
async function pickMaria(balanceCents: string, ...replies: Parameters<ReturnType<typeof fakeFetch>['reply']>) {
  const opened = await openTransfer(balanceCents, found(maria, mariana), ...replies);
  await opened.user.type(within(opened.dialog).getByRole('combobox', { name: 'Para quem?' }), 'mari');
  await opened.user.click(await within(opened.dialog).findByRole('option', { name: /Maria Souza/ }));
  return opened;
}

describe('TransferDialog: who', () => {
  it('asks for 3 letters before searching', async () => {
    const { bff, dialog, user } = await openTransfer('10000');

    await user.type(within(dialog).getByRole('combobox'), 'ma');

    expect(within(dialog).getByText('Digite ao menos 3 letras.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 400));
    expect(bff.calls).toHaveLength(1);
  });

  it('searches once the user stops typing and lists name and masked email', async () => {
    const { bff, dialog, user } = await openTransfer('10000', found(maria, mariana));

    await user.type(within(dialog).getByRole('combobox'), 'mari');

    const options = await within(dialog).findAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['MSMaria Souzama•••@gmail.com', 'MSMariana Soutomo•••@empresa.com']);
    expect(within(dialog).getByText('2 pessoas encontradas.')).toBeInTheDocument();
    // One request for the whole word, not one per keystroke.
    expect(bff.calls.filter((c) => c.url.startsWith('/api/users/search'))).toEqual([expect.objectContaining({ url: '/api/users/search?q=mari' })]);
  });

  it('picks with the arrow keys and Enter', async () => {
    const { dialog, user } = await openTransfer('10000', found(maria, mariana));
    const input = within(dialog).getByRole('combobox');

    await user.type(input, 'mari');
    await within(dialog).findAllByRole('option');
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('option', { name: /Mariana Souto/ })).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');

    expect(await within(dialog).findByText('Mariana Souto')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Valor')).toBeInTheDocument();
  });

  it('says when nobody matches', async () => {
    const { dialog, user } = await openTransfer('10000', found());
    await user.type(within(dialog).getByRole('combobox'), 'xyz');
    expect(await within(dialog).findByText('Nenhuma pessoa encontrada para "xyz".')).toBeInTheDocument();
  });

  it('shows the error when the search is refused (e.g. too many searches)', async () => {
    const { dialog, user } = await openTransfer('10000', { status: 429, body: envelope(429, 'TOO_MANY_REQUESTS') });
    await user.type(within(dialog).getByRole('combobox'), 'mari');
    expect(await within(dialog).findByText(/Muitas tentativas/)).toBeInTheDocument();
  });
});

describe('TransferDialog: how much', () => {
  it('shows the balance, and "Trocar" goes back to the search', async () => {
    const { dialog, user } = await pickMaria('10000');

    expect(within(dialog).getByText('Saldo disponível: R$ 100,00')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Trocar' }));
    expect(within(dialog).getByRole('combobox', { name: 'Para quem?' })).toBeInTheDocument();
  });

  it('above the balance, says how much is missing and offers a deposit of that amount', async () => {
    const { dialog, user } = await pickMaria('10000');

    await user.type(within(dialog).getByLabelText('Valor'), '15000');

    expect(within(dialog).getByText('Saldo insuficiente. Faltam R$ 50,00.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Continuar' })).toBeDisabled();

    await user.click(within(dialog).getByRole('button', { name: 'Depositar R$ 50,00' }));
    const deposit = await screen.findByRole('dialog', { name: 'Depositar' });
    expect(within(deposit).getByLabelText('Valor')).toHaveValue('50,00');
  });

  it('a missing amount under the deposit minimum offers the minimum deposit', async () => {
    const { dialog, user } = await pickMaria('10000');
    await user.type(within(dialog).getByLabelText('Valor'), '10030');
    expect(within(dialog).getByText('Saldo insuficiente. Faltam R$ 0,30.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Depositar R$ 1,00' })).toBeInTheDocument();
  });

  it.each([
    ['nothing typed', '', 'O valor mínimo é R$ 0,01.'],
    ['above R$ 50.000,00', '5000001', 'O valor máximo é R$ 50.000,00.'],
  ])('refuses %s', async (_, digits, message) => {
    const { dialog, user } = await pickMaria('10000000');
    if (digits) await user.type(within(dialog).getByLabelText('Valor'), digits);
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    expect(await within(dialog).findByText(message)).toBeInTheDocument();
  });

  it('counts the message characters up to 140', async () => {
    const { dialog, user } = await pickMaria('10000');
    const message = within(dialog).getByLabelText('Mensagem (opcional)');
    await user.type(message, 'Almoço');
    expect(within(dialog).getByText('6/140')).toBeInTheDocument();
    expect(message).toHaveAttribute('maxLength', '140');
  });
});

describe('TransferDialog: with an empty or negative balance', () => {
  it('a negative balance blocks the transfer and offers to deposit the debt', async () => {
    const { dialog, user } = await openTransfer('-8000');

    expect(within(dialog).getByText('Seu saldo está negativo em R$ 80,00. Deposite pelo menos esse valor para voltar a transferir.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Depositar R$ 80,00' }));
    const deposit = await screen.findByRole('dialog', { name: 'Depositar' });
    expect(within(deposit).getByLabelText('Valor')).toHaveValue('80,00');
    expect(screen.queryByRole('dialog', { name: 'Transferir' })).not.toBeInTheDocument();
  });

  it('a zero balance asks for a deposit first', async () => {
    const { dialog, user } = await openTransfer('0');

    expect(within(dialog).getByText('Você ainda não tem saldo para transferir. Faça um depósito primeiro.')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Depositar' }));
    expect(within(await screen.findByRole('dialog', { name: 'Depositar' })).getByLabelText('Valor')).toHaveValue('0,00');
  });
});

describe('TransferDialog: confirm and send', () => {
  async function toConfirm(...replies: Parameters<ReturnType<typeof fakeFetch>['reply']>) {
    const opened = await pickMaria('10000', ...replies);
    await opened.user.type(within(opened.dialog).getByLabelText('Valor'), '2500');
    await opened.user.type(within(opened.dialog).getByLabelText('Mensagem (opcional)'), '  Almoço ');
    await opened.user.click(within(opened.dialog).getByRole('button', { name: 'Continuar' }));
    return opened;
  }

  it('shows who, how much, the message and the balance after, before sending', async () => {
    const { dialog } = await toConfirm();

    expect(within(dialog).getByText('Passo 3 de 3 · Confira antes de transferir.')).toBeInTheDocument();
    expect(within(dialog).getByText('Maria Souza')).toBeInTheDocument();
    expect(within(dialog).getByText('ma•••@gmail.com')).toBeInTheDocument();
    expect(within(dialog).getByText('R$ 25,00')).toBeInTheDocument();
    expect(within(dialog).getByText('Almoço')).toBeInTheDocument();
    expect(within(dialog).getByText('R$ 75,00')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Transferir R$ 25,00' })).toBeInTheDocument();
  });

  it('sends with an Idempotency-Key, closes, confirms and refreshes the balance', async () => {
    const { bff, dialog, user } = await toConfirm(posted('2500'), active('7500'));

    await user.click(within(dialog).getByRole('button', { name: 'Transferir R$ 25,00' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalledWith('R$ 25,00 enviados para Maria Souza.');
    expect(await screen.findByText('R$ 75,00')).toBeInTheDocument();
    const sent = bff.calls.find((c) => c.method === 'POST');
    expect(sent).toMatchObject({ url: '/api/wallet/transfers', body: { recipientId: maria.id, amountCents: '2500', description: 'Almoço' } });
    expect(sent?.headers['idempotency-key']).toMatch(/^[0-9a-f]{32}$/);
  });

  it('says the transfer is processing when it is still PENDING after the retries', async () => {
    const pending = posted('2500', 'PENDING');
    const { dialog, user } = await toConfirm(pending, pending, pending, pending, active('10000'));

    await user.click(within(dialog).getByRole('button', { name: 'Transferir R$ 25,00' }));

    expect(within(dialog).getByRole('button', { name: 'Transferindo…' })).toBeDisabled();
    await waitFor(() => expect(toast.info).toHaveBeenCalledWith('Transferência em processamento. O saldo atualiza em instantes.'), { timeout: 8000 });
  }, 10_000);

  it('when the server refuses for lack of balance, goes back to the amount with the new balance', async () => {
    const { dialog, user } = await toConfirm({ status: 422, body: envelope(422, 'INSUFFICIENT_BALANCE') }, active('1000'));

    await user.click(within(dialog).getByRole('button', { name: 'Transferir R$ 25,00' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Saldo insuficiente para esta transferência.');
    expect(within(dialog).getByLabelText('Valor')).toHaveValue('25,00');
    expect(await within(dialog).findByText('Saldo insuficiente. Faltam R$ 15,00.')).toBeInTheDocument();
  });

  it('retrying the same transfer after a failure reuses the key', async () => {
    const failed = { status: 503, body: envelope(503, 'API_UNAVAILABLE') };
    const { bff, dialog, user } = await toConfirm(failed, active('10000'), posted('2500'), active('7500'));
    const send = () => user.click(within(dialog).getByRole('button', { name: 'Transferir R$ 25,00' }));

    await send();
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Serviço indisponível no momento.');
    await send();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const keys = bff.calls.filter((c) => c.method === 'POST').map((c) => c.headers['idempotency-key']);
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('"Voltar" keeps what was typed', async () => {
    const { dialog, user } = await toConfirm();
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(within(dialog).getByLabelText('Valor')).toHaveValue('25,00');
    expect(within(dialog).getByLabelText('Mensagem (opcional)')).toHaveValue('  Almoço ');
  });
});
