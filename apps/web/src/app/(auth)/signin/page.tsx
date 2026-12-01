import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SignInForm } from '@/features/auth/components/SignInForm';

export const metadata: Metadata = { title: 'Entrar' };

export default function SignInPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">
          <h1>Entrar</h1>
        </CardTitle>
        <CardDescription>Acesse sua carteira com e-mail e senha.</CardDescription>
      </CardHeader>
      <CardContent>
        {/* The form reads ?next and ?reason from the URL, which is request-time data. */}
        <Suspense>
          <SignInForm />
        </Suspense>
      </CardContent>
    </Card>
  );
}
