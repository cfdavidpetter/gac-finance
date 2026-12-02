/**
 * Money on screen. Values travel as strings of integer cents and are formatted only at the edge, without
 * going through floating point.
 */

const grouping = new Intl.NumberFormat('pt-BR');

/** "125000" -> "R$ 1.250,00"; "-8000" -> "-R$ 80,00". */
export function formatCents(cents: string): string {
  const value = BigInt(cents);
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const reais = grouping.format(abs / 100n);
  const centavos = (abs % 100n).toString().padStart(2, '0');
  return `${negative ? '-' : ''}R$ ${reais},${centavos}`;
}

/** Keystrokes of a currency field -> cents. Only digits count and fill from the right: "1", "10", "100" -> 0,01 / 0,10 / 1,00. */
export function centsFromInput(text: string): string {
  const digits = text.replace(/\D/g, '').replace(/^0+/, '').slice(0, 12);
  return digits || '0';
}

/** Cents -> the text a currency field shows ("12345" -> "123,45"). */
export function inputFromCents(cents: string): string {
  return formatCents(cents).replace(/^-?R\$ /, '');
}

/**
 * How much has to come in before `amountCents` can leave a wallet holding `balanceCents`: zero when the balance
 * covers it. A negative balance adds to it (-80,00 and a 50,00 transfer -> 130,00).
 */
export function shortfallCents(balanceCents: string, amountCents: string): string {
  const missing = BigInt(amountCents) - BigInt(balanceCents);
  return missing > 0n ? missing.toString() : '0';
}
