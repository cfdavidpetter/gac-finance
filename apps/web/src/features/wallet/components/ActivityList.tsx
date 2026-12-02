'use client';

import type { ActivityItem } from '@gac/contracts';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PlusIcon, Undo2Icon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useActivity, useRedirectOnExpiredSession } from '../hooks';
import { ReversalDialog } from './ReversalDialog';

const when = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function ActivityList() {
  const activity = useActivity();
  const [reversing, setReversing] = useState<ActivityItem | null>(null);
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
              <ActivityRow key={item.id} item={item} onReverse={() => setReversing(item)} />
            ))}
          </ul>
        )}
        <ReversalDialog item={reversing} onClose={() => setReversing(null)} />
      </CardContent>
    </Card>
  );
}

function titleOf(item: ActivityItem): string {
  const incoming = item.direction === 'IN';
  const name = item.counterparty?.name;
  switch (item.type) {
    case 'DEPOSIT':
      return 'Depósito';
    case 'TRANSFER':
      return `${incoming ? 'De' : 'Para'} ${name ?? 'outra pessoa'}`;
    case 'REVERSAL':
      return name ? `Estorno ${incoming ? 'de' : 'para'} ${name}` : 'Estorno de depósito';
  }
}

function ActivityRow({ item, onReverse }: { item: ActivityItem; onReverse: () => void }) {
  const incoming = item.direction === 'IN';
  const Icon = item.type === 'REVERSAL' ? Undo2Icon : item.type === 'DEPOSIT' ? PlusIcon : incoming ? ArrowDownLeftIcon : ArrowUpRightIcon;
  const title = titleOf(item);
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
          {item.reversed && ' · Estornada'}
        </span>
      </span>
      {item.reversible && (
        <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={onReverse} aria-label={`Estornar: ${title}`}>
          Estornar
        </Button>
      )}
      <span
        className={cn(
          'shrink-0 font-medium tabular-nums',
          incoming && !failed && !item.reversed && 'text-emerald-700',
          (failed || item.reversed) && 'text-muted-foreground line-through',
        )}
      >
        {incoming ? '+' : '-'}
        {formatCents(item.amountCents)}
      </span>
    </li>
  );
}
