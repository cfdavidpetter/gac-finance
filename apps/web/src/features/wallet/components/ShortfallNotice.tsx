import { DepositLimits } from '@gac/contracts';
import { TriangleAlertIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatCents, shortfallCents } from '@/lib/money';

type Props = {
  balanceCents: string;
  /** The amount the user wants to send. Null before there is one: then only an empty or negative balance is flagged. */
  amountCents: string | null;
  /** Opens the deposit with this amount ("0" = let the user type it). */
  onDeposit: (amountCents: string) => void;
};

/** Says how much is missing to transfer, and offers a deposit of that amount. Renders nothing when the balance covers it. */
export function ShortfallNotice({ balanceCents, amountCents, onDeposit }: Props) {
  const balance = BigInt(balanceCents);
  const debt = balance < 0n ? formatCents((-balance).toString()) : null;

  let message: string;
  let deposit: string;
  if (amountCents === null) {
    if (balance > 0n) return null;
    message = debt
      ? `Seu saldo está negativo em ${debt}. Deposite pelo menos esse valor para voltar a transferir.`
      : 'Você ainda não tem saldo para transferir. Faça um depósito primeiro.';
    deposit = debt ? (-balance).toString() : '0';
  } else {
    const missing = shortfallCents(balanceCents, amountCents);
    if (missing === '0') return null;
    message = debt
      ? `Seu saldo está negativo em ${debt}. Deposite ${formatCents(missing)} para fazer esta transferência.`
      : `Saldo insuficiente. Faltam ${formatCents(missing)}.`;
    deposit = missing;
  }

  // A deposit has its own limits: below the minimum, offer the minimum.
  const offer = deposit === '0' ? '0' : clamp(BigInt(deposit), BigInt(DepositLimits.minCents), BigInt(DepositLimits.maxCents)).toString();

  return (
    <div role="status" className="flex flex-col gap-3 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm">
      <p className="flex items-start gap-2">
        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
        <span>{message}</span>
      </p>
      <Button type="button" size="sm" variant="outline" className="self-start" onClick={() => onDeposit(offer)}>
        {offer === '0' ? 'Depositar' : `Depositar ${formatCents(offer)}`}
      </Button>
    </div>
  );
}

function clamp(value: bigint, min: bigint, max: bigint): bigint {
  return value < min ? min : value > max ? max : value;
}
