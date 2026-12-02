'use client';

import type { ActivityItem } from '@gac/contracts';
import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useActivity, useRedirectOnExpiredSession } from '../hooks';
import { ActivityRow } from './ActivityRow';
import { ReversalDialog } from './ReversalDialog';

export function ActivityList() {
  const activity = useActivity();
  const [reversing, setReversing] = useState<ActivityItem | null>(null);
  useRedirectOnExpiredSession(activity.error);

  return (
    <Card role="region" aria-labelledby="activity-title">
      <CardHeader className="flex flex-row items-center justify-between">
        <h2 id="activity-title" className="text-sm font-medium text-muted-foreground">
          Últimas movimentações
        </h2>
        <Button asChild variant="link" size="sm" className="h-auto p-0">
          <Link href="/statement">
            Ver extrato completo
            <ArrowRightIcon aria-hidden />
          </Link>
        </Button>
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
