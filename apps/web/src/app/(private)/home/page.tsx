import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Brand } from '@/components/Brand';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SignOutButton } from '@/features/auth/components/SignOutButton';
import { ActivityList } from '@/features/wallet/components/ActivityList';
import { BalanceCard } from '@/features/wallet/components/BalanceCard';
import { getCurrentUser } from '@/lib/server/current-user';

export const metadata: Metadata = { title: 'Início' };

export default function HomePage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b bg-background">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-6">
          <Brand href="/home" />
          <SignOutButton />
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 p-6">
        {/* Reads the session at request time, so it streams in behind the boundary. */}
        <Suspense fallback={<ProfileSkeleton />}>
          <Profile />
        </Suspense>
      </main>
    </div>
  );
}

async function Profile() {
  const user = await getCurrentUser('/home');
  const memberSince = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long' }).format(new Date(user.createdAt));

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Olá, {user.firstName}!</h1>
      <BalanceCard />
      <ActivityList />
      <Card>
        <CardHeader>
          <CardTitle>Seus dados</CardTitle>
          <CardDescription>Cliente desde {memberSince}</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Nome</dt>
              <dd className="font-medium">
                {user.firstName} {user.lastName}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">E-mail</dt>
              <dd className="font-medium">{user.email}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true" aria-label="Carregando">
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted" />
      <div className="h-32 animate-pulse rounded-xl bg-muted" />
      <div className="h-48 animate-pulse rounded-xl bg-muted" />
      <div className="h-40 animate-pulse rounded-xl bg-muted" />
    </div>
  );
}
