import { type ActivityItem, StatementLimits } from '@gac/contracts';

/** Excel in Portuguese opens this as-is: `;` between columns, decimal comma, and a BOM so accents come out right. */
const SEPARATOR = ';';
const BOM = '\uFEFF';
const HEADER = ['Data', 'Tipo', 'Movimento', 'Contraparte', 'Descrição', 'Valor (R$)', 'Situação', 'ID'];

const TYPES: Record<ActivityItem['type'], string> = { DEPOSIT: 'Depósito', TRANSFER: 'Transferência', REVERSAL: 'Estorno' };
const STATUSES: Record<ActivityItem['status'], string> = { POSTED: 'Confirmada', PENDING: 'Processando', FAILED: 'Recusada' };

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: StatementLimits.timeZone,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export const StatementCsv = {
  render(items: ActivityItem[]): string {
    const rows = items.map((item) => [
      dateTime.format(new Date(item.createdAt)).replace(',', ''),
      TYPES[item.type],
      item.direction === 'IN' ? 'Entrada' : 'Saída',
      text(item.counterparty?.name ?? ''),
      text(item.description ?? ''),
      amount(item),
      item.reversed ? 'Estornada' : STATUSES[item.status],
      item.id,
    ]);
    return BOM + [HEADER, ...rows].map((row) => row.map(field).join(SEPARATOR)).join('\r\n') + '\r\n';
  },
};

/** Signed, so a sum of the column is the net of the period: 1234,56 or -25,00. */
function amount(item: ActivityItem): string {
  const cents = BigInt(item.amountCents);
  const units = (cents / 100n).toString();
  const rest = (cents % 100n).toString().padStart(2, '0');
  return `${item.direction === 'OUT' ? '-' : ''}${units},${rest}`;
}

/**
 * Text typed by people (names, messages) never starts a formula: a spreadsheet would run `=HYPERLINK(...)`.
 * The quote makes it plain text and stays visible, which is the usual way to defuse it.
 */
function text(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Quotes a field that would break the row: the separator, quotes or line breaks. */
function field(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}
