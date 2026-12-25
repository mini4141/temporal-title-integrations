import { expect, type Page } from '@playwright/test';

export type User = 'ana' | 'rio' | 'cora';
const SERVICE_CLIENT: Record<User, string> = { ana: 'harbor-admin', rio: 'harbor-reviewer', cora: 'cove-reviewer' };

/**
 * Local: types the demo password into the real Keycloak page.
 * Cloud: nobody types a password into Entra ID from a script. The test answers the two browser calls to the
 * identity provider itself and hands over a real access token that Entra ID issued to a service client with the
 * same app role. The API still verifies signature, issuer, audience and role against the Entra ID keys.
 */
export async function signIn(page: Page, user: User, path = '/orders') {
  if (process.env.TARGET === 'cloud') await answerForEntra(page, SERVICE_CLIENT[user]);
  await page.goto(path);
  if (process.env.TARGET !== 'cloud') {
    await page.getByLabel('Username or email').fill(user);
    await page.getByRole('textbox', { name: 'Password' }).fill(process.env.DEMO_PASSWORD ?? '');
    await page.getByRole('button', { name: 'Sign In' }).click();
  }
  await expect(page.locator('.topbar')).toBeVisible();
}

async function answerForEntra(page: Page, client: string) {
  const token = JSON.parse(process.env.TOKENS ?? '{}')[client];
  await page.route(/login\.microsoftonline\.com\/.*\/authorize/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get('code_challenge_method')).toBe('S256');
    const back = new URL(query.get('redirect_uri') as string);
    back.search = new URLSearchParams({ code: 'test', state: query.get('state') as string }).toString();
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
  await page.route(/login\.microsoftonline\.com\/.*\/token/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { access_token: token, id_token: token, token_type: 'Bearer', expires_in: 3000 },
    }),
  );
}

export async function createOrder(page: Page, number: string, parcel = '014-2201') {
  await page.getByRole('button', { name: 'New order' }).click();
  await page.getByLabel('Order number').fill(number);
  await page.getByLabel('Parcel').fill(parcel);
  await page.getByLabel('Address').fill('12 Mill Avenue');
  await page.getByLabel('County').fill('Essex');
  await page.getByRole('button', { name: 'Start order' }).click();
  return page.locator(`tr[data-order="${number}"]`);
}
