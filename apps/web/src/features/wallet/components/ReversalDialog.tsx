'use client';

import type { ActivityItem } from '@gac/contracts';
import { Loader2Icon } from 'lucide-react';
import { toast } from 'sonner';
import { FormAlert } from '@/components/FormAlert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { messageFor } from '@/lib/errors';
import { formatCents } from '@/lib/money';
import { useReversal } from '../hooks';

type Props = {
  /** The operation to give back; null keeps the dialog closed. */
  item: ActivityItem | null;
  onClose: () => void;
};

/** Asks before giving back a deposit or transfer: the money moves right away. */
export function ReversalDialog({ item, onClose }: Props) {
  const reversal = useReversal();

  function close() {
    reversal.reset();
    onClose();
  }

  function changeOpen(next: boolean) {
    // Never close in the middle of it: the user would not see how it ended.
    if (!next && !reversal.isPending) close();
  }

  function confirm() {
    if (!item) return;
    reversal.mutate(
      { operationId: item.id },
      {
        onSuccess: (operation) => {
          if (operation.status === 'POSTED') toast.success(`Estorno de ${formatCents(operation.amountCents)} realizado.`);
          else toast.info('Estorno em processamento. O saldo atualiza em instantes.');
          close();
        },
      },
    );
  }

  const amount = item ? formatCents(item.amountCents) : '';
  const name = item?.counterparty?.name;

  return (
    <Dialog open={item !== null} onOpenChange={changeOpen}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{item?.type === 'DEPOSIT' ? 'Estornar depósito?' : 'Estornar transferência?'}</DialogTitle>
          <DialogDescription>
            {item?.type === 'DEPOSIT'
              ? `${amount} saem da sua conta e voltam para a origem.`
              : `${amount} voltam de ${name ?? 'quem recebeu'} para a sua conta, se o valor ainda estiver lá.`}
          </DialogDescription>
        </DialogHeader>

        <FormAlert message={reversal.error ? messageFor(reversal.error.code) : null} />

        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={reversal.isPending}>
              Cancelar
            </Button>
          </DialogClose>
          <Button type="button" onClick={confirm} disabled={reversal.isPending}>
            {reversal.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
            {reversal.isPending ? 'Estornando…' : 'Estornar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
