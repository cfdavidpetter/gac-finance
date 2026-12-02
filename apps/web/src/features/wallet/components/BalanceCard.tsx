'use client';

import type { WalletResponse } from '@gac/contracts';
import { ArrowUpRightIcon, PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { formatCents } from '@/lib/money';
import { useRedirectOnExpiredSession, useWallet } from '../hooks';
import { DepositDialog } from './DepositDialog';
import { TransferDialog } from './TransferDialog';

type OpenDialog = { kind: 'deposit'; amountCents: string } | { kind: 'transfer' } | null;

export function BalanceCard() {
  const wallet = useWallet();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  useRedirectOnExpiredSession(wallet.error);
  const active = wallet.data?.status === 'ACTIVE';

  return (
    <Card role="region" aria-labelledby="balance-title">
      <CardHeader>
        <h2 id="balance-title" className="text-sm font-medium text-muted-foreground">
          Saldo disponível
        </h2>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end justify-between gap-4">
        <Balance wallet={wallet.data} loading={wallet.isPending} failed={wallet.isError} onRetry={() => void wallet.refetch()} />
        <div className="flex gap-2">
          <Button onClick={() => setDialog({ kind: 'deposit', amountCents: '0' })} disabled={!active}>
            <PlusIcon aria-hidden />
            Depositar
          </Button>
          <Button variant="outline" onClick={() => setDialog({ kind: 'transfer' })} disabled={!active}>
            <ArrowUpRightIcon aria-hidden />
            Transferir
          </Button>
        </div>
      </CardContent>
      <DepositDialog
        open={dialog?.kind === 'deposit'}
        initialAmountCents={dialog?.kind === 'deposit' ? dialog.amountCents : '0'}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <TransferDialog
        open={dialog?.kind === 'transfer'}
        balanceCents={wallet.data?.balanceCents ?? null}
        onOpenChange={(open) => !open && setDialog(null)}
        onDeposit={(amountCents) => setDialog({ kind: 'deposit', amountCents })}
      />
    </Card>
  );
}

type BalanceProps = { wallet: WalletResponse | null | undefined; loading: boolean; failed: boolean; onRetry: () => void };

function Balance({ wallet, loading, failed, onRetry }: BalanceProps) {
  if (loading) return <div className="h-9 w-40 animate-pulse rounded-md bg-muted" aria-busy="true" aria-label="Carregando saldo" />;

  if (failed) {
    return (
      <div className="flex items-center gap-3 text-sm">
        <span className="text-destructive">Não foi possível carregar o saldo.</span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Tentar novamente
        </Button>
      </div>
    );
  }

  if (!wallet || wallet.balanceCents === null) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Preparando sua carteira…
      </p>
    );
  }

  const negative = wallet.balanceCents.startsWith('-');
  return (
    <div className="flex flex-col gap-1">
      <p className={`text-3xl font-semibold tracking-tight tabular-nums ${negative ? 'text-destructive' : ''}`}>{formatCents(wallet.balanceCents)}</p>
      {negative && <p className="text-sm text-muted-foreground">Seu próximo depósito cobre esse valor.</p>}
      {wallet.status === 'BLOCKED' && <p className="text-sm text-destructive">Carteira bloqueada.</p>}
    </div>
  );
}
