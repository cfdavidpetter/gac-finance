import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { ActivityList } from './ActivityList';

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const item = (over: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  type: 'TRANSFER',
  direction: 'OUT',
  status: 'POSTED',
  amountCents: '2500',
  currency: 'BRL',
  counterparty: null,
  description: null,
  reversed: false,
  reversible: false,
  createdAt: '2026-12-01T15:30:00.000Z',
  ...over,
});

function region() {
  return screen.getByRole('region', { name: 'Últimas movimentações' });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ActivityList', () => {
  it('shows who sent, who received, the message and the signed amount', async () => {
    fakeFetch().reply({
      status: 200,
      body: {
        items: [
          item({ direction: 'IN', counterparty: { name: 'Ana Souza' }, description: 'Almoço' }),
          item({ direction: 'OUT', counterparty: { name: 'Bruno Lima' }, amountCents: '1000' }),
          item({ type: 'DEPOSIT', direction: 'IN', amountCents: '10000' }),
        ],
      },
    });
    renderWithProviders(<ActivityList />);

    const rows = await within(region()).findAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('De Ana Souza');
    expect(rows[0]).toHaveTextContent('Almoço');
    expect(rows[0]).toHaveTextContent('+R$ 25,00');
    expect(rows[1]).toHaveTextContent('Para Bruno Lima');
    expect(rows[1]).toHaveTextContent('-R$ 10,00');
    expect(rows[2]).toHaveTextContent('Depósito');
    expect(rows[2]).toHaveTextContent('+R$ 100,00');
  });

  it('marks operations still processing and the refused ones', async () => {
    fakeFetch().reply({
      status: 200,
      body: { items: [item({ status: 'PENDING', counterparty: { name: 'Bruno Lima' } }), item({ status: 'FAILED', counterparty: { name: 'Bruno Lima' } })] },
    });
    renderWithProviders(<ActivityList />);

    const [pending, failed] = await within(region()).findAllByRole('listitem');
    expect(pending).toHaveTextContent('Processando');
    expect(failed).toHaveTextContent('Recusada');
    expect(within(failed!).getByText('-R$ 25,00')).toHaveClass('line-through');
  });

  describe('reversals', () => {
    const sent = item({ id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e', counterparty: { name: 'Bruno Lima' }, reversible: true });
    const reversal = { id: 'r1', type: 'REVERSAL', status: 'POSTED', amountCents: '2500', currency: 'BRL', reversesOperationId: sent.id };

    it('shows a reversal by who it involved, and strikes the operation it gave back', async () => {
      fakeFetch().reply({
        status: 200,
        body: {
          items: [
            item({ type: 'REVERSAL', direction: 'IN', counterparty: { name: 'Bruno Lima' }, description: 'Fraude' }),
            item({ type: 'REVERSAL', direction: 'OUT', counterparty: { name: 'Ana Souza' } }),
            item({ type: 'REVERSAL', direction: 'OUT', amountCents: '3000' }),
            item({ counterparty: { name: 'Bruno Lima' }, reversed: true }),
          ],
        },
      });
      renderWithProviders(<ActivityList />);

      const [back, out, deposit, given] = await within(region()).findAllByRole('listitem');
      expect(back).toHaveTextContent('Estorno de Bruno Lima');
      expect(back).toHaveTextContent('Fraude');
      expect(back).toHaveTextContent('+R$ 25,00');
      expect(out).toHaveTextContent('Estorno para Ana Souza');
      expect(deposit).toHaveTextContent('Estorno de depósito');
      expect(deposit).toHaveTextContent('-R$ 30,00');
      expect(given).toHaveTextContent('Estornada');
      expect(within(given!).getByText('-R$ 25,00')).toHaveClass('line-through');
    });

    it('offers to reverse only what the API says is reversible', async () => {
      fakeFetch().reply({ status: 200, body: { items: [sent, item({ counterparty: { name: 'Carla Dias' } })] } });
      renderWithProviders(<ActivityList />);

      const [first, second] = await within(region()).findAllByRole('listitem');
      expect(within(first!).getByRole('button', { name: 'Estornar: Para Bruno Lima' })).toBeInTheDocument();
      expect(within(second!).queryByRole('button', { name: /Estornar/ })).not.toBeInTheDocument();
    });

    it('asks first, then reverses with an Idempotency-Key and refreshes the activity', async () => {
      toast.success.mockReset();
      const api = fakeFetch().reply(
        { status: 200, body: { items: [sent] } },
        { status: 201, body: reversal },
        { status: 200, body: { items: [] } },
      );
      const { user } = renderWithProviders(<ActivityList />);

      await user.click(await screen.findByRole('button', { name: 'Estornar: Para Bruno Lima' }));
      const dialog = screen.getByRole('dialog', { name: 'Estornar transferência?' });
      expect(dialog).toHaveTextContent('R$ 25,00 voltam de Bruno Lima para a sua conta');
      await user.click(within(dialog).getByRole('button', { name: 'Estornar' }));

      await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Estorno de R$ 25,00 realizado.'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(api.calls[1]).toMatchObject({
        url: `/api/wallet/operations/${sent.id}/reversal`,
        method: 'POST',
        headers: { 'idempotency-key': expect.stringMatching(/^[0-9a-f]{32}$/) },
      });
      await waitFor(() => expect(api.calls).toHaveLength(3));
    });

    it('cancelling sends nothing', async () => {
      const api = fakeFetch().reply({ status: 200, body: { items: [sent] } });
      const { user } = renderWithProviders(<ActivityList />);

      await user.click(await screen.findByRole('button', { name: 'Estornar: Para Bruno Lima' }));
      await user.click(screen.getByRole('button', { name: 'Cancelar' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(api.calls).toHaveLength(1);
    });

    it('when the money was already used, says so and keeps the dialog open; trying again reuses the key', async () => {
      const api = fakeFetch().reply(
        { status: 200, body: { items: [sent] } },
        { status: 422, body: envelope(422, 'REVERSAL_NOT_COVERED') },
        { status: 200, body: { items: [sent] } },
        { status: 422, body: envelope(422, 'REVERSAL_NOT_COVERED') },
        { status: 200, body: { items: [sent] } },
      );
      const { user } = renderWithProviders(<ActivityList />);

      await user.click(await screen.findByRole('button', { name: 'Estornar: Para Bruno Lima' }));
      const dialog = screen.getByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: 'Estornar' }));
      expect(await within(dialog).findByText('Não dá para estornar: o valor já foi usado.')).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Estornar' }));
      await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(2));
      const [a, b] = api.calls.filter((c) => c.method === 'POST');
      expect(b!.headers['idempotency-key']).toBe(a!.headers['idempotency-key']);
    });
  });

  it('links to the full statement', async () => {
    fakeFetch().reply({ status: 200, body: { items: [] } });
    renderWithProviders(<ActivityList />);
    expect(within(region()).getByRole('link', { name: 'Ver extrato completo' })).toHaveAttribute('href', '/statement');
  });

  it('says when there is nothing yet', async () => {
    fakeFetch().reply({ status: 200, body: { items: [] } });
    renderWithProviders(<ActivityList />);
    expect(await within(region()).findByText('Nenhuma movimentação ainda.')).toBeInTheDocument();
  });

  it('offers a retry when it cannot load', async () => {
    const failed = { status: 503, body: envelope(503, 'API_UNAVAILABLE') };
    fakeFetch().reply(failed, failed, { status: 200, body: { items: [] } });
    const { user } = renderWithProviders(<ActivityList />);

    await user.click(await screen.findByRole('button', { name: 'Tentar novamente' }, { timeout: 3000 }));

    expect(await screen.findByText('Nenhuma movimentação ainda.')).toBeInTheDocument();
  });

  it('sends the user to sign in when the session is over', async () => {
    router.replace.mockReset();
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_REFRESH_TOKEN') });
    renderWithProviders(<ActivityList />);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin?next=%2Fhome'));
  });
});
