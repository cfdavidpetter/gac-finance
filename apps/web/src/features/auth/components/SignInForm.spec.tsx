import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { SignInForm } from './SignInForm';

const router = { replace: vi.fn(), refresh: vi.fn() };
let searchParams = new URLSearchParams();

vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => searchParams,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const user = { id: 'u1', email: 'ana@gac.dev', firstName: 'Ana', lastName: 'Souza', createdAt: '2026-12-01T12:00:00.000Z' };

beforeEach(() => {
  router.replace.mockReset();
  router.refresh.mockReset();
  searchParams = new URLSearchParams();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SignInForm', () => {
  it('shows field errors and does not call the BFF when the form is empty', async () => {
    const bff = fakeFetch();
    const { user: u } = renderWithProviders(<SignInForm />);

    await u.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByText('Informe o e-mail.')).toBeInTheDocument();
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true');
    expect(bff.calls).toEqual([]);
  });

  it('signs in through the BFF and goes to the `next` page', async () => {
    searchParams = new URLSearchParams({ next: '/home?tab=1' });
    const bff = fakeFetch().reply({ status: 200, body: user });
    const { user: u } = renderWithProviders(<SignInForm />);

    await u.type(screen.getByLabelText('E-mail'), 'ana@gac.dev');
    await u.type(screen.getByLabelText('Senha'), 'Secret123');
    await u.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home?tab=1'));
    expect(router.refresh).toHaveBeenCalled();
    expect(bff.calls[0]).toMatchObject({ url: '/api/auth/signin', method: 'POST', body: { email: 'ana@gac.dev', password: 'Secret123' } });
  });

  it('ignores an unsafe `next` and goes home', async () => {
    searchParams = new URLSearchParams({ next: '//evil.com' });
    fakeFetch().reply({ status: 200, body: user });
    const { user: u } = renderWithProviders(<SignInForm />);

    await u.type(screen.getByLabelText('E-mail'), 'ana@gac.dev');
    await u.type(screen.getByLabelText('Senha'), 'Secret123');
    await u.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
  });

  it('shows the message for INVALID_CREDENTIALS and stays on the page', async () => {
    fakeFetch().reply({ status: 401, body: envelope(401, 'INVALID_CREDENTIALS') });
    const { user: u } = renderWithProviders(<SignInForm />);

    await u.type(screen.getByLabelText('E-mail'), 'ana@gac.dev');
    await u.type(screen.getByLabelText('Senha'), 'wrong');
    await u.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('E-mail ou senha inválidos.');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('asks to wait when there were too many attempts', async () => {
    fakeFetch().reply({ status: 429, body: envelope(429, 'TOO_MANY_REQUESTS') });
    const { user: u } = renderWithProviders(<SignInForm />);

    await u.type(screen.getByLabelText('E-mail'), 'ana@gac.dev');
    await u.type(screen.getByLabelText('Senha'), 'wrong');
    await u.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Muitas tentativas.');
  });

  it('shows the reason it was sent back to sign in', () => {
    searchParams = new URLSearchParams({ reason: 'USER_NOT_PROVISIONED' });
    renderWithProviders(<SignInForm />);
    expect(screen.getByRole('alert')).toHaveTextContent('Não encontramos o seu cadastro.');
  });
});
