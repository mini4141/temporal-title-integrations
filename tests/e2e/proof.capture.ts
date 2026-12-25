import { expect, test } from '@playwright/test';
import { createOrder, signIn } from './sign-in.ts';

const cloud = process.env.TARGET === 'cloud';
const shot = (name: string) => `${process.env.SHOTS_DIR}/${name}.png`;
const DRILL = process.env.DRILL_ORDER ?? '';
const unique = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}`;

test('dashboard', async ({ page }) => {
  await signIn(page, 'ana');
  for (const [prefix, parcel] of [
    ['T', '031-1180'],
    ['T', 'BAD-0042'],
    ['T', '027-6604'],
  ] as const)
    await expect((await createOrder(page, unique(prefix), parcel)).locator('.state')).toHaveText('review');
  await createOrder(page, unique('T'), '019-3310'); // still being gathered in the picture
  await expect(page.locator('.state--gathering').first()).toBeVisible();
  await expect(page.locator('.provider--done').first()).toBeVisible();
  await page.screenshot({ path: shot(cloud ? '01-cloud-dashboard' : '01-dashboard') });
  if (cloud) return;
  await page.getByRole('link', { name: 'Admin' }).click();
  await expect(page.getByRole('cell', { name: 'court' })).toBeVisible();
  await page.screenshot({ path: shot('04-tenant-a-theme') });
});

test('drill order', async ({ page }) => {
  test.skip(!DRILL, 'no drill order');
  await signIn(page, 'rio');
  await page.getByLabel('Search').fill(DRILL);
  await page.locator(`tr[data-order="${DRILL}"]`).getByRole('link').click();
  await expect(page.locator('.timeline')).toContainText('Notified by webhook');
  await page.screenshot({ path: shot(cloud ? '02-cloud-drill' : '06-drill-order'), fullPage: true });
});

test('temporal history', async ({ page }) => {
  test.skip(!DRILL, 'no drill order');
  await page.goto(
    `${process.env.TEMPORAL_UI_URL ?? 'http://localhost:8233'}/namespaces/default/workflows/order-harbor-${DRILL}`,
  );
  await expect(page.getByText('askProvider').first()).toBeVisible();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: shot(cloud ? '03-cloud-temporal-history' : '02-temporal-history'), fullPage: true });
});

test('review form', async ({ page }) => {
  test.skip(cloud, 'local only');
  await signIn(page, 'rio');
  const row = await createOrder(page, unique('T'), '042-7715');
  await expect(row.locator('.state')).toHaveText('review');
  await row.getByRole('link').click();
  await page.getByLabel('Amount due (USD)').fill('12,5');
  await page.getByLabel('Instrument').first().fill('19-42');
  await expect(page.getByText('Use the form 2019-004211')).toBeVisible();
  await page.screenshot({ path: shot('03-review-form'), fullPage: true });
});

test('tenant b on a phone', async ({ browser }) => {
  test.skip(cloud, 'local only');
  const page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  ).newPage();
  await signIn(page, 'cora');
  await expect((await createOrder(page, unique('C'), '088-1020')).locator('.state')).toHaveText('review');
  await page.screenshot({ path: shot('05-tenant-b-mobile') });
});

test('trace', async ({ page }) => {
  test.skip(cloud || !DRILL, 'local only');
  await page.goto('http://localhost:16686/search?service=api&operation=POST&limit=20&lookback=1h');
  const traces = await (
    await page.request.get('http://localhost:16686/api/traces?service=worker&limit=100&lookback=1h')
  ).json();
  const [largest] = traces.data
    .filter((t: { processes: object }) => Object.keys(t.processes).length > 1)
    .sort((a: { spans: unknown[] }, b: { spans: unknown[] }) => b.spans.length - a.spans.length);
  await page.goto(`http://localhost:16686/trace/${largest.traceID}`);
  await page.waitForTimeout(2000);
  await page.screenshot({ path: shot('07-trace') });
});

test('entra sign-in page', async ({ page }) => {
  test.skip(!cloud, 'cloud only');
  // Nothing is intercepted here: Entra ID accepts the client, the redirect address and the scope.
  await page.goto('/orders');
  await expect(page).toHaveURL(/login\.microsoftonline\.com/);
  await expect(page.getByRole('textbox')).toBeVisible();
  await expect(page.locator('body')).not.toContainText('AADSTS');
  await page.waitForTimeout(2000); // the page fades in
  await page.screenshot({ path: shot('04-cloud-entra-sign-in') });
});
