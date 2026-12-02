import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { ActivityList } from './ActivityList';

const router = { replace: vi.fn(), refresh: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));

const item = (over: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  type: 'TRANSFER',
  direction: 'OUT',
  status: 'POSTED',
  amountCents: '2500',
  currency: 'BRL',
  counterparty: null,
  description: null,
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
