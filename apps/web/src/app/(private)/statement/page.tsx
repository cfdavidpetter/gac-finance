import type { Metadata } from 'next';
import { Suspense } from 'react';
import { StatementView } from '@/features/wallet/components/StatementView';

export const metadata: Metadata = { title: 'Extrato' };

export default function StatementPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Extrato</h1>
      {/* The period comes from the URL, read on the client. */}
      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" aria-busy="true" aria-label="Carregando" />}>
        <StatementView />
      </Suspense>
    </div>
  );
}
