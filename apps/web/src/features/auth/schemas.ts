import { z } from 'zod';

const email = z.string().trim().min(1, 'Informe o e-mail.').pipe(z.email('E-mail inválido.'));

export const SignInFormSchema = z.object({
  email,
  password: z.string().min(1, 'Informe a senha.'),
});
export type SignInFormValues = z.infer<typeof SignInFormSchema>;

/** Same rules as the API (and the Keycloak password policy), so most errors are caught before submit. */
export const SignUpFormSchema = z
  .object({
    firstName: z.string().trim().min(1, 'Informe o nome.').max(80, 'Use no máximo 80 caracteres.'),
    lastName: z.string().trim().min(1, 'Informe o sobrenome.').max(80, 'Use no máximo 80 caracteres.'),
    email,
    password: z
      .string()
      .min(8, 'Use ao menos 8 caracteres.')
      .max(128, 'Use no máximo 128 caracteres.')
      .regex(/\d/, 'Inclua ao menos um número.'),
    confirmPassword: z.string().min(1, 'Repita a senha.'),
  })
  .refine((v) => v.password === v.confirmPassword, { path: ['confirmPassword'], message: 'As senhas não conferem.' })
  .refine((v) => v.password.toLowerCase() !== v.email.toLowerCase(), {
    path: ['password'],
    message: 'A senha não pode ser igual ao e-mail.',
  });
export type SignUpFormValues = z.infer<typeof SignUpFormSchema>;
