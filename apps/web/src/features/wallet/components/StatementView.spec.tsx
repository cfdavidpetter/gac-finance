import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { StatementView } from './StatementView';

// 02/12/2026 12:00 in São Paulo.
const NOW = new Date('2026-12-02T15:00:00Z');

const navigation = vi.hoisted(() => ({ query: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(navigation.query),
  useRouter: () => ({ replace: navigation.replace, refresh: vi.fn() }),
  usePathname: () => '/statement',
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast }));

const item = (over: Record<string, unknown>) => ({
  id: crypto.randomUUID(),
  type: 'DEPOSIT',
  direction: 'IN',
  status: 'POSTED',
  amountCents: '10000',
  currency: 'BRL',
  counterparty: null,
  description: null,
  reversed: false,
  reversible: false,
  createdAt: '2026-12-02T13:30:00.000Z',
  ...over,
});

const page = (over: Record<string, unknown> = {}) => ({
  from: '2026-11-03',
  to: '2026-12-02',
  items: [],
  nextCursor: null,
  totals: { inCents: '150000', outCents: '2500' },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  navigation.query = '';
  navigation.replace.mockReset();
  toast.error.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('StatementView', () => {
  it('without a period in the URL, shows the last 30 days with the totals of the period', async () => {
    const api = fakeFetch().reply({ status: 200, body: page() });
    renderWithProviders(<StatementView />);

    const summary = await screen.findByRole('region', { name: 'Resumo do período' });
    expect(api.calls[0]!.url).toBe('/api/wallet/statement?from=2026-11-03&to=2026-12-02');
    expect(screen.getByLabelText('De')).toHaveValue('2026-11-03');
    expect(screen.getByLabelText('Até')).toHaveValue('2026-12-02');
    expect(summary).toHaveTextContent('De 03/11/2026 a 02/12/2026');
    await waitFor(() => expect(within(summary).getByText('+R$ 1.500,00')).toBeInTheDocument());
    expect(within(summary).getByText('-R$ 25,00')).toBeInTheDocument();
    expect(within(summary).getByText('R$ 1.475,00')).toBeInTheDocument();
    expect(await screen.findByText('Nenhuma movimentação neste período.')).toBeInTheDocument();
  });

  it('uses the period of the URL and splits the operations by day, showing only the time', async () => {
    navigation.query = 'from=2026-11-01&to=2026-12-02';
    const api = fakeFetch().reply({
      status: 200,
      body: page({
        items: [
          item({ createdAt: '2026-12-02T13:30:00.000Z' }),
          item({ type: 'TRANSFER', direction: 'OUT', counterparty: { name: 'Bruno Lima' }, createdAt: '2026-12-01T20:00:00.000Z' }),
          item({ createdAt: '2026-11-20T12:00:00.000Z' }),
        ],
      }),
    });
    renderWithProviders(<StatementView />);

    const today = await screen.findByRole('region', { name: 'Hoje' });
    expect(api.calls[0]!.url).toBe('/api/wallet/statement?from=2026-11-01&to=2026-12-02');
    expect(within(today).getByRole('listitem')).toHaveTextContent('10:30');
    expect(within(screen.getByRole('region', { name: 'Ontem' })).getByRole('listitem')).toHaveTextContent('Para Bruno Lima');
    expect(screen.getByRole('region', { name: '20 de nov.' })).toBeInTheDocument();
  });

  it('"Carregar mais" brings the next page with the cursor and adds it below', async () => {
    const api = fakeFetch().reply(
      { status: 200, body: page({ items: [item({ description: 'primeira' })], nextCursor: 'cursor-1' }) },
      { status: 200, body: page({ items: [item({ description: 'segunda', createdAt: '2026-11-25T12:00:00.000Z' })] }) },
    );
    const { user } = renderWithProviders(<StatementView />);

    await user.click(await screen.findByRole('button', { name: 'Carregar mais' }));

    expect(await screen.findByText('segunda')).toBeInTheDocument();
    expect(screen.getByText('primeira')).toBeInTheDocument();
    expect(api.calls[1]!.url).toBe('/api/wallet/statement?from=2026-11-03&to=2026-12-02&cursor=cursor-1');
    expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
  });

  it('changing a date or picking a shortcut writes the period to the URL', async () => {
    fakeFetch().reply({ status: 200, body: page() });
    const { user } = renderWithProviders(<StatementView />);
    await screen.findByText('Nenhuma movimentação neste período.');

    expect(screen.getByRole('button', { name: '30 dias' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: '7 dias' }));
    expect(navigation.replace).toHaveBeenLastCalledWith('/statement?from=2026-11-26&to=2026-12-02', { scroll: false });

    // The date picker fires once, with the whole date.
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-10-15' } });
    expect(navigation.replace).toHaveBeenLastCalledWith('/statement?from=2026-10-15&to=2026-12-02', { scroll: false });
  });

  it('a start after the end, or more than a year, is explained and asks nothing', async () => {
    const api = fakeFetch();
    navigation.query = 'from=2026-12-02&to=2026-11-01';
    const { unmount } = renderWithProviders(<StatementView />);
    expect(screen.getByRole('alert')).toHaveTextContent('A data inicial precisa ser anterior à final.');
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
    unmount();

    navigation.query = 'from=2025-01-01&to=2026-12-02';
    renderWithProviders(<StatementView />);
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha um período de até 366 dias.');
    expect(api.calls).toEqual([]);
  });

  it('exports the period as the file the API names', async () => {
    const createObjectURL = vi.fn(() => 'blob:statement');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const csv = new Response('﻿Data;Tipo\r\n', {
      status: 200,
      headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="extrato-2026-11-03-a-2026-12-02.csv"' },
    });
    const fetchMock = vi.fn(async (url: string) =>
      url.includes('/export') ? csv : new Response(JSON.stringify(page()), { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { user } = renderWithProviders(<StatementView />);

    await user.click(await screen.findByRole('button', { name: 'Exportar CSV' }));

    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith('/api/wallet/statement/export?from=2026-11-03&to=2026-12-02', { method: 'GET' });
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe('extrato-2026-11-03-a-2026-12-02.csv');
    expect(createObjectURL).toHaveBeenCalled();
    click.mockRestore();
  });

  it('when the export fails, says why', async () => {
    fakeFetch().reply({ status: 200, body: page() }, { status: 503, body: envelope(503, 'API_UNAVAILABLE') });
    const { user } = renderWithProviders(<StatementView />);

    await user.click(await screen.findByRole('button', { name: 'Exportar CSV' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Serviço indisponível no momento. Tente de novo em instantes.'));
  });

  it('offers a retry when it cannot load', async () => {
    const failed = { status: 503, body: envelope(503, 'API_UNAVAILABLE') };
    fakeFetch().reply(failed, failed, { status: 200, body: page() });
    const { user } = renderWithProviders(<StatementView />);

    await user.click(await screen.findByRole('button', { name: 'Tentar novamente' }, { timeout: 3000 }));

    expect(await screen.findByText('Nenhuma movimentação neste período.')).toBeInTheDocument();
  });
});
