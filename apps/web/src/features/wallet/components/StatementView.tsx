'use client';

import { type ActivityItem, StatementLimits } from '@gac/contracts';
import { DownloadIcon, Loader2Icon } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { type Day, dayLabel, dayOf, daysIn, formatDay, isDay, lastDays } from '@/lib/dates';
import { messageFor } from '@/lib/errors';
import { formatCents } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useRedirectOnExpiredSession, useStatement, useStatementExport } from '../hooks';
import { ActivityRow } from './ActivityRow';
import { ReversalDialog } from './ReversalDialog';

const PRESETS = [7, 30, 90] as const;

/** Why a period cannot be asked for, or null. The API checks the same. */
export function periodProblem(from: Day, to: Day): string | null {
  if (from > to) return 'A data inicial precisa ser anterior à final.';
  if (daysIn(from, to) > StatementLimits.maxDays) return `Escolha um período de até ${StatementLimits.maxDays} dias.`;
  return null;
}

/** The period lives in the URL (?from=&to=), so reloading or sharing the page keeps it. Default: the last 30 days. */
function usePeriod() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const fallback = lastDays(StatementLimits.defaultDays);
  const from = params.get('from');
  const to = params.get('to');
  const period = { from: isDay(from) ? from : fallback.from, to: isDay(to) ? to : fallback.to };

  function setPeriod(next: { from: Day; to: Day }) {
    router.replace(`${pathname}?${new URLSearchParams(next)}`, { scroll: false });
  }
  return [period, setPeriod] as const;
}

export function StatementView() {
  const [period, setPeriod] = usePeriod();
  const problem = periodProblem(period.from, period.to);
  const statement = useStatement(problem ? null : period);
  const download = useStatementExport();
  const [reversing, setReversing] = useState<ActivityItem | null>(null);
  useRedirectOnExpiredSession(statement.error, '/statement');

  const pages = statement.data?.pages ?? [];
  const items = pages.flatMap((page) => page.items);
  const totals = pages[0]?.totals;

  function exportCsv() {
    download.mutate(period, { onError: (error) => toast.error(messageFor(error.code)) });
  }

  return (
    <div className="flex flex-col gap-6">
      <Card role="region" aria-label="Período">
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <DayField id="from" label="De" value={period.from} onChange={(from) => setPeriod({ ...period, from })} />
            <DayField id="to" label="Até" value={period.to} onChange={(to) => setPeriod({ ...period, to })} />
            <div className="flex gap-1" role="group" aria-label="Atalhos de período">
              {PRESETS.map((days) => {
                const preset = lastDays(days);
                const active = preset.from === period.from && preset.to === period.to;
                return (
                  <Button key={days} type="button" size="sm" variant={active ? 'secondary' : 'ghost'} aria-pressed={active} onClick={() => setPeriod(preset)}>
                    {days} dias
                  </Button>
                );
              })}
            </div>
            <Button type="button" variant="outline" size="sm" className="ml-auto" onClick={exportCsv} disabled={!!problem || download.isPending}>
              {download.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <DownloadIcon aria-hidden />}
              {download.isPending ? 'Exportando…' : 'Exportar CSV'}
            </Button>
          </div>
          {problem && (
            <p role="alert" className="text-sm text-destructive">
              {problem}
            </p>
          )}
        </CardContent>
      </Card>

      {!problem && <Summary from={period.from} to={period.to} totals={totals} />}

      {!problem && (
        <Card role="region" aria-labelledby="statement-title">
          <CardHeader>
            <h2 id="statement-title" className="text-sm font-medium text-muted-foreground">
              Movimentações
            </h2>
          </CardHeader>
          <CardContent>
            {statement.isPending ? (
              <div className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando movimentações">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />
                ))}
              </div>
            ) : statement.isError ? (
              <div className="flex items-center gap-3 text-sm">
                <span className="text-destructive">Não foi possível carregar o extrato.</span>
                <Button variant="outline" size="sm" onClick={() => void statement.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            ) : items.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhuma movimentação neste período.</p>
            ) : (
              <div className="flex flex-col gap-6">
                {byDay(items).map(([day, dayItems]) => (
                  <section key={day} aria-label={dayLabel(day)}>
                    <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{dayLabel(day)}</h3>
                    <ul className="flex flex-col divide-y">
                      {dayItems.map((item) => (
                        <ActivityRow key={item.id} item={item} timeOnly onReverse={() => setReversing(item)} />
                      ))}
                    </ul>
                  </section>
                ))}
                {statement.hasNextPage && (
                  <Button variant="outline" className="self-center" onClick={() => void statement.fetchNextPage()} disabled={statement.isFetchingNextPage}>
                    {statement.isFetchingNextPage && <Loader2Icon className="animate-spin" aria-hidden />}
                    {statement.isFetchingNextPage ? 'Carregando…' : 'Carregar mais'}
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <ReversalDialog item={reversing} onClose={() => setReversing(null)} />
    </div>
  );
}

function DayField({ id, label, value, onChange }: { id: string; label: string; value: Day; onChange: (day: Day) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {/* A half-typed date is empty: only a complete one changes the period. */}
      <Input id={id} type="date" className="w-40" value={value} onChange={(e) => isDay(e.target.value) && onChange(e.target.value)} />
    </div>
  );
}

function Summary({ from, to, totals }: { from: Day; to: Day; totals?: { inCents: string; outCents: string } }) {
  const net = totals ? (BigInt(totals.inCents) - BigInt(totals.outCents)).toString() : null;
  return (
    <Card role="region" aria-label="Resumo do período">
      <CardContent className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          De {formatDay(from)} a {formatDay(to)}
        </p>
        <dl className="grid gap-4 sm:grid-cols-3">
          <Total label="Entradas" value={totals ? `+${formatCents(totals.inCents)}` : null} className="text-emerald-700" />
          <Total label="Saídas" value={totals ? `-${formatCents(totals.outCents)}` : null} />
          <Total label="Resultado" value={net === null ? null : formatCents(net)} />
        </dl>
      </CardContent>
    </Card>
  );
}

function Total({ label, value, className }: { label: string; value: string | null; className?: string }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={cn('text-xl font-semibold tabular-nums', className)}>
        {value ?? <span className="inline-block h-7 w-28 animate-pulse rounded-md bg-muted align-middle" aria-label="Carregando" />}
      </dd>
    </div>
  );
}

/** Newest first, as the API sends them, split into São Paulo days. */
function byDay(items: ActivityItem[]): [Day, ActivityItem[]][] {
  const groups: [Day, ActivityItem[]][] = [];
  for (const item of items) {
    const day = dayOf(item.createdAt);
    const last = groups.at(-1);
    if (last?.[0] === day) last[1].push(item);
    else groups.push([day, [item]]);
  }
  return groups;
}
