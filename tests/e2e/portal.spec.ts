import { expect, test } from '@playwright/test';
import { createOrder, signIn } from './sign-in.ts';

const unique = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

test('a reviewer creates, corrects and releases an order', async ({ page }) => {
  const number = unique('E2E');
  await signIn(page, 'rio');
  await expect(page.getByTestId('live')).toHaveText('Live');
  const row = await createOrder(page, number);
  // No reload: the row changes through server-sent events.
  await expect(row.locator('.state')).toHaveText('review');
  await row.getByRole('link').click();

  const amount = page.getByLabel('Amount due (USD)');
  await amount.fill('12,5');
  await expect(page.getByText('Enter an amount such as 1250.50')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save version' })).toBeDisabled();
  await amount.fill('1320.75');
  await page.getByRole('button', { name: 'Save version' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved as version 2.');

  await page.getByRole('button', { name: 'Release report' }).click();
  await expect(page.getByTestId('state')).toHaveText('released');
  await expect(page.locator('.timeline')).toContainText('Notified by webhook');
  await expect(page.locator('.timeline')).toContainText('Notified by email');
});

test('a malformed provider answer is rejected and shown', async ({ page }) => {
  const number = unique('BAD');
  await signIn(page, 'rio');
  const row = await createOrder(page, number, 'BAD-0001');
  await expect(row.locator('.state')).toHaveText('review');
  await expect(row.locator('.provider--rejected')).toHaveText(/court/);
  await row.getByRole('link').click();
  await expect(page.getByTestId('rejected')).toContainText('does not fit the schema');
});

test('roles: a reviewer cannot open the admin page or its API, an admin can', async ({ page, browser }) => {
  let token = '';
  page.on('request', (r) => {
    if (r.url().endsWith('/api/me')) token = r.headers().authorization ?? '';
  });
  await signIn(page, 'rio', '/admin');
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  const answer = await page.request.get('/api/admin/summary', { headers: { authorization: token } });
  expect(answer.status()).toBe(403);

  const context = await browser.newContext();
  const admin = await context.newPage();
  await signIn(admin, 'ana', '/admin');
  await expect(admin.getByRole('heading', { name: 'Branding' })).toBeVisible();
  await context.close();
});

test('tokens stay out of browser storage and the content security policy holds', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy/i.test(m.text())) violations.push(m.text());
  });
  await signIn(page, 'rio');
  await expect(page.locator('.grid')).toBeVisible();
  const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
  expect(stored).not.toContain('access_token');
  expect(violations).toEqual([]);
});
