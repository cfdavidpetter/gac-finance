import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
import { SignInForm } from './SignInForm';
import { SignOutButton } from './SignOutButton';
import { SignUpForm } from './SignUpForm';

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

describe('SignUpForm', () => {
  async function fill(u: ReturnType<typeof renderWithProviders>['user'], overrides: Record<string, string> = {}) {
    const values = { Nome: 'Ana', Sobrenome: 'Souza', 'E-mail': 'ana@gac.dev', Senha: 'Secret123', 'Confirme a senha': 'Secret123', ...overrides };
    for (const [label, value] of Object.entries(values)) {
      if (value) await u.type(screen.getByLabelText(label), value);
    }
  }

  it('creates the account through the BFF without sending the confirmation, then goes home', async () => {
    const bff = fakeFetch().reply({ status: 201, body: user });
    const { user: u } = renderWithProviders(<SignUpForm />);

    await fill(u);
    await u.click(screen.getByRole('button', { name: 'Criar conta' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(bff.calls[0]).toMatchObject({
      url: '/api/auth/signup',
      body: { firstName: 'Ana', lastName: 'Souza', email: 'ana@gac.dev', password: 'Secret123' },
    });
    expect(bff.calls[0]?.body).not.toHaveProperty('confirmPassword');
  });

  it('validates the password confirmation before submitting', async () => {
    const bff = fakeFetch();
    const { user: u } = renderWithProviders(<SignUpForm />);

    await fill(u, { 'Confirme a senha': 'Different123' });
    await u.click(screen.getByRole('button', { name: 'Criar conta' }));

    expect(await screen.findByText('As senhas não conferem.')).toBeInTheDocument();
    expect(bff.calls).toEqual([]);
  });

  it('shows the message for EMAIL_ALREADY_REGISTERED', async () => {
    fakeFetch().reply({ status: 409, body: envelope(409, 'EMAIL_ALREADY_REGISTERED') });
    const { user: u } = renderWithProviders(<SignUpForm />);

    await fill(u);
    await u.click(screen.getByRole('button', { name: 'Criar conta' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Este e-mail já está cadastrado.');
  });
});

describe('SignOutButton', () => {
  it('signs out through the BFF and goes to /signin', async () => {
    const bff = fakeFetch().reply({ status: 204 });
    const { user: u } = renderWithProviders(<SignOutButton />);

    await u.click(screen.getByRole('button', { name: 'Sair' }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin'));
    expect(bff.calls[0]).toMatchObject({ url: '/api/auth/signout', method: 'POST' });
  });

  it('goes to /signin even if the BFF fails', async () => {
    fakeFetch().reply({ status: 503, body: envelope(503, 'API_UNAVAILABLE') });
    const { user: u } = renderWithProviders(<SignOutButton />);
    await u.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/signin'));
  });
});
