'use client';

import type { WalletResponse } from '@gac/contracts';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { formatCents } from '@/lib/money';
import { useRedirectOnExpiredSession, useWallet } from '../hooks';
import { DepositDialog } from './DepositDialog';

export function BalanceCard() {
  const wallet = useWallet();
  const [depositOpen, setDepositOpen] = useState(false);
  useRedirectOnExpiredSession(wallet.error);

  return (
    <Card role="region" aria-labelledby="balance-title">
      <CardHeader>
        <h2 id="balance-title" className="text-sm font-medium text-muted-foreground">
          Saldo disponível
        </h2>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end justify-between gap-4">
        <Balance wallet={wallet.data} loading={wallet.isPending} failed={wallet.isError} onRetry={() => void wallet.refetch()} />
        <Button onClick={() => setDepositOpen(true)} disabled={wallet.data?.status !== 'ACTIVE'}>
          <PlusIcon aria-hidden />
          Depositar
        </Button>
      </CardContent>
      <DepositDialog open={depositOpen} onOpenChange={setDepositOpen} />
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
