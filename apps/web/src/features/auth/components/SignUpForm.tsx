'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2Icon } from 'lucide-react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { messageFor } from '@/lib/errors';
import { useSignUp } from '../hooks';
import { SignUpFormSchema, type SignUpFormValues } from '../schemas';
import { FormAlert } from '@/components/FormAlert';

export function SignUpForm() {
  const signUp = useSignUp();
  const form = useForm<SignUpFormValues>({
    resolver: zodResolver(SignUpFormSchema),
    defaultValues: { firstName: '', lastName: '', email: '', password: '', confirmPassword: '' },
  });
  const { errors } = form.formState;

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(({ confirmPassword: _, ...body }) => signUp.mutate(body))}
    >
      <FieldGroup>
        <FormAlert message={signUp.error ? messageFor(signUp.error.code) : null} />

        <div className="grid gap-7 sm:grid-cols-2 sm:gap-4">
          <Field data-invalid={!!errors.firstName}>
            <FieldLabel htmlFor="firstName">Nome</FieldLabel>
            <Input id="firstName" autoComplete="given-name" aria-invalid={!!errors.firstName} {...form.register('firstName')} />
            <FieldError errors={[errors.firstName]} />
          </Field>
          <Field data-invalid={!!errors.lastName}>
            <FieldLabel htmlFor="lastName">Sobrenome</FieldLabel>
            <Input id="lastName" autoComplete="family-name" aria-invalid={!!errors.lastName} {...form.register('lastName')} />
            <FieldError errors={[errors.lastName]} />
          </Field>
        </div>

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
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...form.register('password')}
          />
          <FieldDescription>Ao menos 8 caracteres, com um número.</FieldDescription>
          <FieldError errors={[errors.password]} />
        </Field>

        <Field data-invalid={!!errors.confirmPassword}>
          <FieldLabel htmlFor="confirmPassword">Confirme a senha</FieldLabel>
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...form.register('confirmPassword')}
          />
          <FieldError errors={[errors.confirmPassword]} />
        </Field>

        <Button type="submit" className="w-full" disabled={signUp.isPending}>
          {signUp.isPending && <Loader2Icon className="animate-spin" aria-hidden />}
          Criar conta
        </Button>

        <p className="text-center text-sm text-muted-foreground">
          Já tem conta?{' '}
          <Link href="/signin" className="font-medium text-foreground underline underline-offset-4">
            Entrar
          </Link>
        </p>
      </FieldGroup>
    </form>
  );
}
