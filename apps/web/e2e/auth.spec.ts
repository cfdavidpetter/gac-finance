import { expect, type Page, test } from '@playwright/test';
import { uniqueEmail } from './stack';

const PASSWORD = 'Secret123';

/** The form alert. Next also renders an empty role="alert" route announcer, so match by text. */
function formAlert(page: Page, text: string) {
  return page.getByRole('alert').filter({ hasText: text });
}

async function signUpThroughForm(page: Page, email = uniqueEmail()) {
  await page.goto('/signup');
  await page.getByLabel('Nome', { exact: true }).fill('Ana');
  await page.getByLabel('Sobrenome').fill('Souza');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirme a senha').fill(PASSWORD);
  await page.getByRole('button', { name: 'Criar conta' }).click();
  return email;
}

async function signInThroughForm(page: Page, email: string, password = PASSWORD) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Creates an account through the BFF and drops the session, leaving the browser signed out. */
async function createAccount(page: Page): Promise<string> {
  const email = uniqueEmail();
  const res = await page.request.post('/api/auth/signup', {
    data: { email, password: PASSWORD, firstName: 'Ana', lastName: 'Souza' },
  });
  expect(res.status()).toBe(201);
  await page.context().clearCookies();
  return email;
}

test('a visitor without a session is sent to sign in, keeping the destination', async ({ page }) => {
  await page.goto('/home');
  await expect(page).toHaveURL(/\/signin\?next=%2Fhome$/);
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
});

test('sign up opens the session, survives a reload and sign out ends it', async ({ page }) => {
  const email = await signUpThroughForm(page);

  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();

  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/signin$/);

  await page.goto('/home');
  await expect(page).toHaveURL(/\/signin\?next=%2Fhome$/);
});

test('sign in with an existing account goes to the requested page', async ({ page }) => {
  const email = await createAccount(page);

  await page.goto('/home');
  await expect(page).toHaveURL(/\/signin\?next=%2Fhome$/);
  await signInThroughForm(page, email.toUpperCase());

  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();
});

test('wrong password shows an error and stays on the sign in page', async ({ page }) => {
  const email = await createAccount(page);

  await page.goto('/signin');
  await signInThroughForm(page, email, 'Wrong12345');

  await expect(formAlert(page, 'E-mail ou senha inválidos.')).toBeVisible();
  await expect(page).toHaveURL(/\/signin$/);
});

test('signing up with an email already registered shows an error', async ({ page }) => {
  const email = await createAccount(page);

  await signUpThroughForm(page, email);

  await expect(formAlert(page, 'Este e-mail já está cadastrado.')).toBeVisible();
  await expect(page).toHaveURL(/\/signup$/);
});

test('the form validates before calling the server', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/auth/')) requests.push(r.url());
  });

  await page.goto('/signup');
  await page.getByLabel('Senha', { exact: true }).fill('short');
  await page.getByRole('button', { name: 'Criar conta' }).click();

  await expect(page.getByText('Informe o nome.')).toBeVisible();
  await expect(page.getByText('Use ao menos 8 caracteres.')).toBeVisible();
  expect(requests).toEqual([]);
});

test('an expired access token is renewed with the refresh token, transparently', async ({ page, context }) => {
  await signUpThroughForm(page);
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();

  // Simulates the 5-minute access token expiring: only the refresh cookie is left.
  await context.clearCookies({ name: 'gac_at' });
  await page.goto('/home');

  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('heading', { name: 'Olá, Ana!' })).toBeVisible();
  const names = (await context.cookies()).map((c) => c.name);
  expect(names).toContain('gac_at');
});

test('session tokens are httpOnly and never reach the browser JavaScript', async ({ page, context }) => {
  await signUpThroughForm(page);
  await expect(page).toHaveURL(/\/home$/);

  const cookies = await context.cookies();
  for (const name of ['gac_at', 'gac_rt']) {
    expect(cookies.find((c) => c.name === name)).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
  }
  expect(await page.evaluate(() => document.cookie)).not.toMatch(/gac_/);
});
