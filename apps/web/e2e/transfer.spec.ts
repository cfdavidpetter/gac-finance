import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { uniqueEmail } from './stack';

const PASSWORD = 'Secret123';

/** A signed-in browser of its own (cookies are per context). */
async function newPerson(browser: Browser, firstName: string, lastName: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  const res = await page.request.post('/api/auth/signup', { data: { email: uniqueEmail(), password: PASSWORD, firstName, lastName } });
  expect(res.status()).toBe(201);
  await page.goto('/home');
  await expect(balance(page).getByText('R$ 0,00')).toBeVisible();
  return page;
}

/** A surname nobody else in the run has, so the search finds exactly one person. */
function uniqueSurname(): string {
  return `Zx${randomUUID().replace(/[\d-]/g, '').slice(0, 8)}`;
}

function balance(page: Page) {
  return page.getByRole('region', { name: 'Saldo disponível' });
}

function activity(page: Page) {
  return page.getByRole('region', { name: 'Últimas movimentações' });
}

async function deposit(page: Page, digits: string) {
  await balance(page).getByRole('button', { name: 'Depositar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Depositar' });
  await dialog.getByLabel('Valor').pressSequentially(digits);
  await dialog.getByRole('button', { name: 'Depositar' }).click();
  await expect(dialog).toBeHidden();
}

/** Opens the transfer, finds the person and lands on the amount step. */
async function startTransfer(page: Page, search: string, name: string) {
  await balance(page).getByRole('button', { name: 'Transferir' }).click();
  const dialog = page.getByRole('dialog', { name: 'Transferir' });
  await dialog.getByRole('combobox', { name: 'Para quem?' }).fill(search);
  await dialog.getByRole('option', { name: new RegExp(name) }).click();
  return dialog;
}

test('a user finds another by name, sends money, and the other sees who sent it', async ({ browser }) => {
  const surname = uniqueSurname();
  const ana = await newPerson(browser, 'Ana', 'Souza');
  const bruno = await newPerson(browser, 'Bruno', surname);
  await deposit(ana, '10000');

  const dialog = await startTransfer(ana, `bruno ${surname}`, `Bruno ${surname}`);
  await expect(dialog.getByText('Saldo disponível: R$ 100,00')).toBeVisible();
  await dialog.getByLabel('Valor').pressSequentially('2500');
  await dialog.getByLabel('Mensagem (opcional)').fill('Almoço de sexta');
  await dialog.getByRole('button', { name: 'Continuar' }).click();

  await expect(dialog.getByText('Saldo após')).toBeVisible();
  await expect(dialog.getByText('R$ 75,00')).toBeVisible();
  await dialog.getByRole('button', { name: 'Transferir R$ 25,00' }).click();

  await expect(dialog).toBeHidden();
  await expect(ana.getByText(`R$ 25,00 enviados para Bruno ${surname}.`)).toBeVisible();
  await expect(balance(ana).getByText('R$ 75,00')).toBeVisible();
  await expect(activity(ana).getByRole('listitem').first()).toContainText(`Para Bruno ${surname}`);

  await bruno.reload();
  await expect(balance(bruno).getByText('R$ 25,00')).toBeVisible();
  const received = activity(bruno).getByRole('listitem').first();
  await expect(received).toContainText('De Ana Souza');
  await expect(received).toContainText('Almoço de sexta');
  await expect(received).toContainText('+R$ 25,00');
});

test('without enough balance, the form says how much is missing and the deposit covers it', async ({ browser }) => {
  const surname = uniqueSurname();
  const ana = await newPerson(browser, 'Ana', 'Souza');
  await newPerson(browser, 'Carla', surname);
  await deposit(ana, '5000');

  let dialog = await startTransfer(ana, surname, `Carla ${surname}`);
  await dialog.getByLabel('Valor').pressSequentially('8000');
  await expect(dialog.getByText('Saldo insuficiente. Faltam R$ 30,00.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continuar' })).toBeDisabled();

  await dialog.getByRole('button', { name: 'Depositar R$ 30,00' }).click();
  const depositDialog = ana.getByRole('dialog', { name: 'Depositar' });
  await expect(depositDialog.getByLabel('Valor')).toHaveValue('30,00');
  await depositDialog.getByRole('button', { name: 'Depositar' }).click();
  await expect(balance(ana).getByText('R$ 80,00')).toBeVisible();

  dialog = await startTransfer(ana, surname, `Carla ${surname}`);
  await dialog.getByLabel('Valor').pressSequentially('8000');
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await dialog.getByRole('button', { name: 'Transferir R$ 80,00' }).click();
  await expect(balance(ana).getByText('R$ 0,00')).toBeVisible();
});

test('with no balance, the transfer asks for a deposit first', async ({ browser }) => {
  const ana = await newPerson(browser, 'Ana', 'Souza');

  await balance(ana).getByRole('button', { name: 'Transferir' }).click();
  const dialog = ana.getByRole('dialog', { name: 'Transferir' });

  await expect(dialog.getByText('Você ainda não tem saldo para transferir. Faça um depósito primeiro.')).toBeVisible();
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
});

/** Sends `digits` cents to the person found by `search`. */
async function send(page: Page, search: string, name: string, digits: string, label: string) {
  const dialog = await startTransfer(page, search, name);
  await dialog.getByLabel('Valor').pressSequentially(digits);
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await dialog.getByRole('button', { name: `Transferir ${label}` }).click();
  await expect(dialog).toBeHidden();
}

test('the sender reverses a transfer from the activity and the money comes back; once spent, it cannot', async ({ browser }) => {
  const [anaSurname, brunoSurname] = [uniqueSurname(), uniqueSurname()];
  const ana = await newPerson(browser, 'Ana', anaSurname);
  const bruno = await newPerson(browser, 'Bruno', brunoSurname);
  await deposit(ana, '10000');
  await send(ana, `bruno ${brunoSurname}`, `Bruno ${brunoSurname}`, '2500', 'R$ 25,00');
  await expect(balance(ana).getByText('R$ 75,00')).toBeVisible();

  await activity(ana).getByRole('button', { name: `Estornar: Para Bruno ${brunoSurname}` }).click();
  const confirm = ana.getByRole('dialog', { name: 'Estornar transferência?' });
  await expect(confirm).toContainText(`R$ 25,00 voltam de Bruno ${brunoSurname} para a sua conta`);
  await confirm.getByRole('button', { name: 'Estornar' }).click();

  await expect(confirm).toBeHidden();
  await expect(ana.getByText('Estorno de R$ 25,00 realizado.')).toBeVisible();
  await expect(balance(ana).getByText('R$ 100,00')).toBeVisible();
  await expect(activity(ana).getByRole('listitem').first()).toContainText(`Estorno de Bruno ${brunoSurname}`);
  await expect(activity(ana).getByRole('listitem').nth(1)).toContainText('Estornada');

  await bruno.reload();
  await expect(balance(bruno).getByText('R$ 0,00')).toBeVisible();
  await expect(activity(bruno).getByRole('listitem').first()).toContainText(`Estorno para Ana ${anaSurname}`);

  // Bruno spends part of a second transfer: Ana can no longer take it back.
  await send(ana, `bruno ${brunoSurname}`, `Bruno ${brunoSurname}`, '2500', 'R$ 25,00');
  await bruno.reload();
  await send(bruno, `ana ${anaSurname}`, `Ana ${anaSurname}`, '1000', 'R$ 10,00');
  await ana.reload();
  await activity(ana).getByRole('button', { name: `Estornar: Para Bruno ${brunoSurname}` }).click();
  const refused = ana.getByRole('dialog', { name: 'Estornar transferência?' });
  await refused.getByRole('button', { name: 'Estornar' }).click();
  await expect(refused.getByText('Não dá para estornar: o valor já foi usado.')).toBeVisible();
});
