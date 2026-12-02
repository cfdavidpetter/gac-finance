import type { ActivityItem } from '@gac/contracts';
import { describe, expect, it } from 'vitest';
import { StatementCsv } from './StatementCsv.js';

const item = (over: Partial<ActivityItem>): ActivityItem => ({
  id: '5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
  type: 'TRANSFER',
  direction: 'OUT',
  status: 'POSTED',
  amountCents: '2500',
  currency: 'BRL',
  counterparty: { name: 'Bruno Lima' },
  description: 'Almoço',
  reversed: false,
  reversible: true,
  createdAt: '2026-12-02T17:30:00.000Z',
  ...over,
});

const lines = (csv: string) => csv.replace(/^\uFEFF/, '').trimEnd().split('\r\n');

describe('StatementCsv', () => {
  it('opens in Excel pt-BR: BOM, `;`, CRLF and a header row', () => {
    const csv = StatementCsv.render([]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines(csv)).toEqual(['Data;Tipo;Movimento;Contraparte;Descrição;Valor (R$);Situação;ID']);
  });

  it('writes one row per operation, in São Paulo time, with a signed decimal-comma amount', () => {
    const csv = StatementCsv.render([
      item({}),
      item({ type: 'DEPOSIT', direction: 'IN', amountCents: '123456', counterparty: null, description: null }),
      item({ type: 'REVERSAL', direction: 'IN', amountCents: '5', description: 'Fraude' }),
    ]);
    expect(lines(csv).slice(1)).toEqual([
      '02/12/2026 14:30;Transferência;Saída;Bruno Lima;Almoço;-25,00;Confirmada;5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
      '02/12/2026 14:30;Depósito;Entrada;;;1234,56;Confirmada;5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
      '02/12/2026 14:30;Estorno;Entrada;Bruno Lima;Fraude;0,05;Confirmada;5d6e7f80-91a2-4b3c-8d4e-5f6a7b8c9d0e',
    ]);
  });

  it('says what happened to each one', () => {
    const status = (over: Partial<ActivityItem>) => lines(StatementCsv.render([item(over)]))[1]!.split(';')[6];
    expect(status({ status: 'PENDING' })).toBe('Processando');
    expect(status({ status: 'FAILED' })).toBe('Recusada');
    expect(status({ reversed: true })).toBe('Estornada');
  });

  it('quotes text with the separator, quotes or line breaks', () => {
    const csv = StatementCsv.render([item({ description: 'Pizza; "a melhor"\nda cidade' })]);
    expect(csv).toContain(';"Pizza; ""a melhor""\nda cidade";');
  });

  it('never lets text people typed start a formula', () => {
    const row = lines(StatementCsv.render([item({ description: '=HYPERLINK("http://x")', counterparty: { name: '+Ana' } })]))[1]!;
    expect(row).toContain(";'+Ana;");
    expect(row).toContain(`;"'=HYPERLINK(""http://x"")";`);
  });
});
