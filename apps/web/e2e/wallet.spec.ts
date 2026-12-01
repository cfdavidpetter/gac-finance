import { expect, type Page, test } from '@playwright/test';
import { uniqueEmail } from './stack';

const PASSWORD = 'Secret123';

async function signUp(page: Page) {
  const res = await page.request.post('/api/auth/signup', {
    data: { email: uniqueEmail(), password: PASSWORD, firstName: 'Ana', lastName: 'Souza' },
  });
  expect(res.status()).toBe(201);
}

function balance(page: Page) {
  return page.getByRole('region', { name: 'Saldo disponível' });
}

async function deposit(page: Page, digits: string) {
  await balance(page).getByRole('button', { name: 'Depositar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Depositar' });
  await dialog.getByLabel('Valor').pressSequentially(digits);
  await dialog.getByRole('button', { name: 'Depositar' }).click();
  return dialog;
}

test('a new user sees a zero balance, deposits and the balance goes up', async ({ page }) => {
  await signUp(page);
  await page.goto('/home');

  // The wallet is created right after sign up; the card waits for it.
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();

  const dialog = await deposit(page, '10050');

  await expect(dialog).toBeHidden();
  await expect(page.getByText('Depósito de R$ 100,50 realizado.')).toBeVisible();
  await expect(balance(page).getByText('R$ 100,50')).toBeVisible();

  await deposit(page, '2000');
  await expect(balance(page).getByText('R$ 120,50')).toBeVisible();

  await page.reload();
  await expect(balance(page).getByText('R$ 120,50')).toBeVisible();
});

test('the deposit form refuses an amount out of range before calling the server', async ({ page }) => {
  await signUp(page);
  await page.goto('/home');
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();

  const requests: string[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/wallet/deposits')) requests.push(r.url());
  });

  const dialog = await deposit(page, '50');

  await expect(dialog.getByText('O valor mínimo é R$ 1,00.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toBeHidden();
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();
  expect(requests).toEqual([]);
});

test('a double click deposits once', async ({ page }) => {
  await signUp(page);
  await page.goto('/home');
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();

  await balance(page).getByRole('button', { name: 'Depositar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Depositar' });
  await dialog.getByLabel('Valor').pressSequentially('5000');
  await dialog.getByRole('button', { name: 'Depositar' }).dblclick();

  await expect(dialog).toBeHidden();
  await expect(balance(page).getByText('R$ 50,00')).toBeVisible();
  await page.reload();
  await expect(balance(page).getByText('R$ 50,00')).toBeVisible();
});

test('an expired access token is renewed by the BFF while using the wallet', async ({ page, context }) => {
  await signUp(page);
  await page.goto('/home');
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();

  await context.clearCookies({ name: 'gac_at' });
  await deposit(page, '1000');

  await expect(balance(page).getByText('R$ 10,00')).toBeVisible();
  expect((await context.cookies()).map((c) => c.name)).toContain('gac_at');
});
