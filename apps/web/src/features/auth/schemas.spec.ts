import { describe, expect, it } from 'vitest';
import { SignInFormSchema, SignUpFormSchema } from './schemas';

const valid = {
  firstName: 'Ana',
  lastName: 'Souza',
  email: 'ana@gac.dev',
  password: 'Secret123',
  confirmPassword: 'Secret123',
};

function issues(values: unknown) {
  const result = SignUpFormSchema.safeParse(values);
  return result.success ? {} : Object.fromEntries(result.error.issues.map((i) => [i.path.join('.'), i.message]));
}

describe('SignUpFormSchema', () => {
  it('accepts valid data', () => {
    expect(SignUpFormSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['short password', { password: 'Abc123', confirmPassword: 'Abc123' }, 'password', 'Use ao menos 8 caracteres.'],
    ['password without digit', { password: 'abcdefgh', confirmPassword: 'abcdefgh' }, 'password', 'Inclua ao menos um número.'],
    ['different confirmation', { confirmPassword: 'Other1234' }, 'confirmPassword', 'As senhas não conferem.'],
    ['invalid email', { email: 'ana' }, 'email', 'E-mail inválido.'],
    ['blank first name', { firstName: '  ' }, 'firstName', 'Informe o nome.'],
  ])('rejects %s', (_, override, field, message) => {
    expect(issues({ ...valid, ...override })[field]).toBe(message);
  });

  it('rejects a password equal to the email (Keycloak notEmail policy)', () => {
    const email = 'ana1@gac.dev';
    expect(issues({ ...valid, email, password: email, confirmPassword: email }).password).toBe('A senha não pode ser igual ao e-mail.');
  });
});

describe('SignInFormSchema', () => {
  it('requires email and password', () => {
    const result = SignInFormSchema.safeParse({ email: '', password: '' });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toEqual(['Informe o e-mail.', 'Informe a senha.']);
  });
});
