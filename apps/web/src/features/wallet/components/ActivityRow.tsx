'use client';

import { type ActivityItem, StatementLimits } from '@gac/contracts';
import { ArrowDownLeftIcon, ArrowUpRightIcon, PlusIcon, Undo2Icon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatTime } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';

const when = new Intl.DateTimeFormat('pt-BR', {
  timeZone: StatementLimits.timeZone,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function titleOf(item: ActivityItem): string {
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

/** One operation seen from the caller's wallet. Under a day heading, `timeOnly` shows just the time. */
export function ActivityRow({ item, onReverse, timeOnly = false }: { item: ActivityItem; onReverse: () => void; timeOnly?: boolean }) {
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
          {timeOnly ? formatTime(item.createdAt) : when.format(new Date(item.createdAt))}
          {item.status === 'PENDING' && ' · Processando'}
          {failed && ' · Recusada'}
          {item.reversed && ' · Estornada'}
        </span>
      </span>
      {item.reversible && (
        <Button variant="ghost" size="sm" className="shrink-0 text-muted-foreground" onClick={onReverse} aria-label={`Estornar: ${title}`}>
          <Undo2Icon aria-hidden />
          {/* Icon only on small screens, so the name keeps the room. */}
          <span className="hidden sm:inline">Estornar</span>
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
