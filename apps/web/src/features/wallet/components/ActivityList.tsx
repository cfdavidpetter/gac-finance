'use client';

import type { ActivityItem } from '@gac/contracts';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useActivity, useRedirectOnExpiredSession } from '../hooks';

const when = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function ActivityList() {
  const activity = useActivity();
  useRedirectOnExpiredSession(activity.error);

  return (
    <Card role="region" aria-labelledby="activity-title">
      <CardHeader>
        <h2 id="activity-title" className="text-sm font-medium text-muted-foreground">
          Últimas movimentações
        </h2>
      </CardHeader>
      <CardContent>
        {activity.isPending ? (
          <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando movimentações">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />
            ))}
          </div>
        ) : activity.isError ? (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-destructive">Não foi possível carregar as movimentações.</span>
            <Button variant="outline" size="sm" onClick={() => void activity.refetch()}>
              Tentar novamente
            </Button>
          </div>
        ) : activity.data.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma movimentação ainda.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {activity.data.items.map((item) => (
              <ActivityRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function ActivityRow({ item }: { item: ActivityItem }) {
  const incoming = item.direction === 'IN';
  const Icon = item.type === 'DEPOSIT' ? PlusIcon : incoming ? ArrowDownLeftIcon : ArrowUpRightIcon;
  const title = item.type === 'DEPOSIT' ? 'Depósito' : `${incoming ? 'De' : 'Para'} ${item.counterparty?.name ?? 'outra pessoa'}`;
  const failed = item.status === 'FAILED';

  return (
    <li className="flex items-center gap-3 py-3 text-sm">
      <span
        aria-hidden
        className={cn('flex size-9 shrink-0 items-center justify-center rounded-full', incoming ? 'bg-emerald-500/10 text-emerald-700' : 'bg-muted')}
      >
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{title}</span>
        {item.description && <span className="truncate text-muted-foreground">{item.description}</span>}
        <span className="text-xs text-muted-foreground">
          {when.format(new Date(item.createdAt))}
          {item.status === 'PENDING' && ' · Processando'}
          {failed && ' · Recusada'}
        </span>
      </span>
      <span className={cn('shrink-0 font-medium tabular-nums', incoming && !failed && 'text-emerald-700', failed && 'text-muted-foreground line-through')}>
        {incoming ? '+' : '-'}
        {formatCents(item.amountCents)}
      </span>
    </li>
  );
}
