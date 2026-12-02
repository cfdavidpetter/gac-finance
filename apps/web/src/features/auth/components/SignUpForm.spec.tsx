import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { envelope, fakeFetch } from '@/test/fake-api';
import { renderWithProviders } from '@/test/render';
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
