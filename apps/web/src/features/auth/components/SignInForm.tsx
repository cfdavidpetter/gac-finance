'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2Icon } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { messageFor } from '@/lib/errors';
import { useSignIn } from '../hooks';
import { SignInFormSchema, type SignInFormValues } from '../schemas';
import { FormAlert } from '@/components/FormAlert';

export function SignInForm() {
  const searchParams = useSearchParams();
  const signIn = useSignIn(searchParams.get('next'));
  const reason = searchParams.get('reason');
  const form = useForm<SignInFormValues>({
    resolver: zodResolver(SignInFormSchema),
    defaultValues: { email: '', password: '' },
  });
  const { errors } = form.formState;

  const alert = signIn.error ? messageFor(signIn.error.code) : reason ? messageFor(reason) : null;

  return (
    <form noValidate onSubmit={form.handleSubmit((values) => signIn.mutate(values))}>
      <FieldGroup>
        <FormAlert message={alert} />

        <Field data-invalid={!!errors.email}>
          <FieldLabel htmlFor="email">E-mail</FieldLabel>
          <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...form.register('email')} />
          <FieldError errors={[errors.email]} />
        </Field>

        <Field data-invalid={!!errors.password}>
          <FieldLabel htmlFor="password">Senha</FieldLabel>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...form.register('password')}
          />
          <FieldError errors={[errors.password]} />
        </Field>

        <Button type="submit" className="w-full" disabled={signIn.isPending}>
          {signIn.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
          Entrar
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          Ainda não tem conta?{' '}
          <Link href="/signup" className="font-medium text-foreground underline underline-offset-4">
            Criar conta
          </Link>
        </p>
      </FieldGroup>
    </form>
  );
}
