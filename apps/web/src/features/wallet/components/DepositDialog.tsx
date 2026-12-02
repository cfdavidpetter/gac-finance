'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2Icon } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { FormAlert } from '@/components/FormAlert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { messageFor } from '@/lib/errors';
import { centsFromInput, formatCents, inputFromCents } from '@/lib/money';
import { useDeposit } from '../hooks';
import { DepositFormSchema, type DepositFormValues } from '../schemas';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Prefilled amount, e.g. what is missing for a transfer. */
  initialAmountCents?: string;
};

export function DepositDialog({ open, onOpenChange, initialAmountCents = '0' }: Props) {
  const deposit = useDeposit();
  const form = useForm<DepositFormValues>({
    resolver: zodResolver(DepositFormSchema),
    defaultValues: { amountCents: '0' },
  });

  useEffect(() => {
    if (open) form.reset({ amountCents: initialAmountCents });
  }, [open, initialAmountCents, form]);
  const amountCents = form.watch('amountCents');
  const { errors } = form.formState;

  function close() {
    form.reset();
    deposit.reset();
    onOpenChange(false);
  }

  function changeOpen(next: boolean) {
    // Never close in the middle of a deposit: the user would not see how it ended.
    if (deposit.isPending) return;
    if (next) onOpenChange(true);
    else close();
  }

  function submit(values: DepositFormValues) {
    deposit.mutate(values, {
      onSuccess: (operation) => {
        if (operation.status === 'POSTED') toast.success(`Depósito de ${formatCents(operation.amountCents)} realizado.`);
        else toast.info('Depósito em processamento. O saldo atualiza em instantes.');
        close();
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-sm">
        <form noValidate onSubmit={form.handleSubmit(submit)} className="flex flex-col gap-6">
          <DialogHeader>
            <DialogTitle>Depositar</DialogTitle>
            <DialogDescription>O valor cai na hora na sua conta.</DialogDescription>
          </DialogHeader>

          <FormAlert message={deposit.error ? messageFor(deposit.error.code) : null} />

          <Field data-invalid={!!errors.amountCents}>
            <FieldLabel htmlFor="amount">Valor</FieldLabel>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">R$</span>
              <Input
                id="amount"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                className="pl-9 text-right tabular-nums"
                aria-invalid={!!errors.amountCents}
                aria-describedby="amount-hint"
                value={inputFromCents(amountCents)}
                onChange={(e) => form.setValue('amountCents', centsFromInput(e.target.value), { shouldValidate: form.formState.isSubmitted })}
              />
            </div>
            <FieldDescription id="amount-hint">Mínimo R$ 1,00 · máximo R$ 50.000,00</FieldDescription>
            <FieldError errors={[errors.amountCents]} />
          </Field>

          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={deposit.isPending}>
                Cancelar
              </Button>
            </DialogClose>
            <Button type="submit" disabled={deposit.isPending}>
              {deposit.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
              {deposit.isPending ? 'Depositando…' : 'Depositar'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
