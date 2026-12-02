import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { uniqueEmail } from './stack';

async function signUp(page: Page) {
  const res = await page.request.post('/api/auth/signup', {
    data: { email: uniqueEmail(), password: 'Secret123', firstName: 'Ana', lastName: 'Souza' },
  });
  expect(res.status()).toBe(201);
  await page.goto('/home');
  await expect(page.getByRole('region', { name: 'Saldo disponível' }).getByText('R$ 0,00')).toBeVisible();
}

/** Through the BFF, like the deposit dialog does: R$ 1,00, 1,01, 1,02... */
async function deposits(page: Page, count: number) {
  for (let i = 0; i < count; i++) {
    const res = await page.request.post('/api/wallet/deposits', {
      data: { amountCents: String(100 + i) },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(res.status()).toBe(201);
  }
}

function menu(page: Page) {
  return page.getByRole('navigation', { name: 'Principal' });
}

test('the statement pages through the period, totals it, exports it, and the menu goes back home', async ({ page }) => {
  await signUp(page);
  await deposits(page, 21); // R$ 23,10 in all

  await menu(page).getByRole('link', { name: 'Extrato' }).click();
  await expect(page).toHaveURL(/\/statement$/);
  await expect(page.getByRole('heading', { name: 'Extrato' })).toBeVisible();
  await expect(menu(page).getByRole('link', { name: 'Extrato' })).toHaveAttribute('aria-current', 'page');

  const summary = page.getByRole('region', { name: 'Resumo do período' });
  await expect(summary.getByText('+R$ 23,10')).toBeVisible();
  await expect(summary.getByText('-R$ 0,00')).toBeVisible();

  const movements = page.getByRole('region', { name: 'Movimentações' });
  await expect(movements.getByRole('listitem')).toHaveCount(20);
  await movements.getByRole('button', { name: 'Carregar mais' }).click();
  await expect(movements.getByRole('listitem')).toHaveCount(21);
  await expect(movements.getByRole('button', { name: 'Carregar mais' })).toBeHidden();
  await expect(movements.getByRole('region', { name: 'Hoje' })).toBeVisible();

  // The shortcut writes the period to the URL: a reload keeps it.
  await page.getByRole('button', { name: '7 dias' }).click();
  await expect(page).toHaveURL(/\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
  await page.reload();
  await expect(page.getByRole('button', { name: '7 dias' })).toHaveAttribute('aria-pressed', 'true');

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^extrato-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.csv$/);
  const bytes = await readFile((await file.path())!);
  // The BOM survives the BFF, so Excel reads the accents.
  expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  const lines = bytes.subarray(3).toString('utf8').trimEnd().split('\r\n');
  expect(lines[0]).toBe('Data;Tipo;Movimento;Contraparte;Descrição;Valor (R$);Situação;ID');
  expect(lines).toHaveLength(22);
  expect(lines[1]).toContain(';Depósito;Entrada;;;1,20;Confirmada;');

  await menu(page).getByRole('link', { name: 'Início' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('region', { name: 'Últimas movimentações' }).getByRole('link', { name: 'Ver extrato completo' })).toBeVisible();
});

test('without a session, the statement sends to sign in and comes back', async ({ page }) => {
  await page.goto('/statement?from=2026-11-01&to=2026-11-30');
  await expect(page).toHaveURL(/\/signin\?next=%2Fstatement%3Ffrom%3D2026-11-01%26to%3D2026-11-30$/);
});
