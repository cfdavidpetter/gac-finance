'use client';

import { ErrorCodes, TransferLimits, type UserSearchResult } from '@gac/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2Icon } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormAlert } from '@/components/FormAlert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { messageFor } from '@/lib/errors';
import { centsFromInput, formatCents, inputFromCents, shortfallCents } from '@/lib/money';
import { useTransfer } from '../hooks';
import { TransferFormSchema, type TransferFormValues } from '../schemas';
import { Initials } from './Initials';
import { RecipientSearch } from './RecipientSearch';
import { ShortfallNotice } from './ShortfallNotice';

type Step = 'recipient' | 'amount' | 'confirm';

const DESCRIPTIONS: Record<Step, string> = {
  recipient: 'Passo 1 de 3 · Para quem você quer enviar?',
  amount: 'Passo 2 de 3 · Quanto você quer enviar?',
  confirm: 'Passo 3 de 3 · Confira antes de transferir.',
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Current balance; null while it is not known. */
  balanceCents: string | null;
  /** Leaves the transfer for a deposit of this amount ("0" = the user types it). */
  onDeposit: (amountCents: string) => void;
};

/**
 * Who, how much, confirm. The balance is checked as the amount is typed; the server checks again and, if it
 * refuses for lack of balance (another transfer got there first), the dialog goes back to the amount.
 */
export function TransferDialog({ open, onOpenChange, balanceCents, onDeposit }: Props) {
  const transfer = useTransfer();
  const [step, setStep] = useState<Step>('recipient');
  const [recipient, setRecipient] = useState<UserSearchResult | null>(null);
  const form = useForm<TransferFormValues>({
    resolver: zodResolver(TransferFormSchema),
    defaultValues: { amountCents: '0', description: '' },
  });
  const amountCents = form.watch('amountCents');
  const description = form.watch('description');
  const { errors } = form.formState;

  const balance = balanceCents ?? '0';
  const blocked = BigInt(balance) <= 0n;
  const missing = shortfallCents(balance, amountCents);

  function reset() {
    form.reset();
    transfer.reset();
    setRecipient(null);
    setStep('recipient');
  }

  function close() {
    reset();
    onOpenChange(false);
  }

  function changeOpen(next: boolean) {
    // Never close in the middle of a transfer: the user would not see how it ended.
    if (transfer.isPending) return;
    if (next) onOpenChange(true);
    else close();
  }

  function goTo(next: Step) {
    transfer.reset();
    setStep(next);
  }

  function deposit(amount: string) {
    close();
    onDeposit(amount);
  }

  function choose(user: UserSearchResult) {
    setRecipient(user);
    goTo('amount');
  }

  function send() {
    if (!recipient) return;
    const values = form.getValues();
    const body = { recipientId: recipient.id, amountCents: values.amountCents, ...(values.description.trim() ? { description: values.description.trim() } : {}) };
    transfer.mutate(body, {
      onSuccess: (operation) => {
        if (operation.status === 'POSTED') toast.success(`${formatCents(operation.amountCents)} enviados para ${recipient.name}.`);
        else toast.info('Transferência em processamento. O saldo atualiza em instantes.');
        close();
      },
      onError: (error) => {
        if (error.code === ErrorCodes.INSUFFICIENT_BALANCE) setStep('amount');
        if (error.code === ErrorCodes.RECIPIENT_NOT_FOUND || error.code === ErrorCodes.SELF_TRANSFER_NOT_ALLOWED) setStep('recipient');
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Transferir</DialogTitle>
          <DialogDescription>{blocked ? 'Para transferir, você precisa de saldo.' : DESCRIPTIONS[step]}</DialogDescription>
        </DialogHeader>

        <FormAlert message={transfer.error ? messageFor(transfer.error.code) : null} />

        {blocked ? (
          <>
            <ShortfallNotice balanceCents={balance} amountCents={null} onDeposit={deposit} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Fechar
              </Button>
            </DialogFooter>
          </>
        ) : step === 'recipient' ? (
          <>
            <RecipientSearch onSelect={choose} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancelar
              </Button>
            </DialogFooter>
          </>
        ) : step === 'amount' && recipient ? (
          <form noValidate className="flex flex-col gap-6" onSubmit={form.handleSubmit(() => {
            if (missing === '0') goTo('confirm');
          })}>
            <RecipientCard recipient={recipient} onChange={() => goTo('recipient')} />

            <Field data-invalid={!!errors.amountCents}>
              <FieldLabel htmlFor="transfer-amount">Valor</FieldLabel>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">R$</span>
                <Input
                  id="transfer-amount"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  className="pl-9 text-right tabular-nums"
                  aria-invalid={!!errors.amountCents}
                  aria-describedby="transfer-amount-hint"
                  value={inputFromCents(amountCents)}
                  onChange={(e) => form.setValue('amountCents', centsFromInput(e.target.value), { shouldValidate: form.formState.isSubmitted })}
                />
              </div>
              <FieldDescription id="transfer-amount-hint">Saldo disponível: {formatCents(balance)}</FieldDescription>
              <FieldError errors={[errors.amountCents]} />
            </Field>

            <ShortfallNotice balanceCents={balance} amountCents={amountCents} onDeposit={deposit} />

            <Field data-invalid={!!errors.description}>
              <FieldLabel htmlFor="transfer-description">Mensagem (opcional)</FieldLabel>
              <Input
                id="transfer-description"
                autoComplete="off"
                maxLength={TransferLimits.descriptionMaxLength}
                aria-describedby="transfer-description-count"
                {...form.register('description')}
              />
              <FieldDescription id="transfer-description-count" className="text-right tabular-nums">
                {description.length}/{TransferLimits.descriptionMaxLength}
              </FieldDescription>
              <FieldError errors={[errors.description]} />
            </Field>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => goTo('recipient')}>
                Voltar
              </Button>
              <Button type="submit" disabled={missing !== '0'}>
                Continuar
              </Button>
            </DialogFooter>
          </form>
        ) : recipient ? (
          <div className="flex flex-col gap-6">
            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3 text-sm">
              <dt className="text-muted-foreground">Para</dt>
              <dd>
                <span className="block font-medium">{recipient.name}</span>
                <span className="block text-muted-foreground">{recipient.maskedEmail}</span>
              </dd>
              <dt className="text-muted-foreground">Valor</dt>
              <dd className="font-medium tabular-nums">{formatCents(amountCents)}</dd>
              {description.trim() && (
                <>
                  <dt className="text-muted-foreground">Mensagem</dt>
                  <dd className="break-words">{description.trim()}</dd>
                </>
              )}
              <dt className="border-t pt-3 text-muted-foreground">Saldo após</dt>
              <dd className="border-t pt-3 tabular-nums">{formatCents((BigInt(balance) - BigInt(amountCents)).toString())}</dd>
            </dl>

            <DialogFooter>
              <Button type="button" variant="outline" disabled={transfer.isPending} onClick={() => goTo('amount')}>
                Voltar
              </Button>
              <Button type="button" disabled={transfer.isPending} onClick={send}>
                {transfer.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
                {transfer.isPending ? 'Transferindo…' : `Transferir ${formatCents(amountCents)}`}
              </Button>
            </DialogFooter>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function RecipientCard({ recipient, onChange }: { recipient: UserSearchResult; onChange: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-md border px-3 py-2 text-sm">
      <Initials name={recipient.name} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{recipient.name}</span>
        <span className="truncate text-muted-foreground">{recipient.maskedEmail}</span>
      </span>
      <Button type="button" variant="ghost" size="sm" onClick={onChange}>
        Trocar
      </Button>
    </div>
  );
}
