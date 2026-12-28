import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, createInvite, fillInAccount, GRACE, signIn } from './accounts.ts';
import { test } from './installation.ts';

const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const menuButton = (page: Page, { name }: typeof ADA) =>
  page.getByRole('button', { name: `account menu for ${name}` });

test('leads from setup to an invited account that can sign in again', async ({ page, browser, baseURL }) => {
  await createAccount(page);
  await page.goto('/members');
  await page.getByRole('button', { name: 'Invite people' }).click();
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByRole('textbox', { name: 'Invite link' }).inputValue();
  const token = new URL(link).hash.slice(1);

  // Another browser, with the keyboard alone.
  await using context = await browser.newContext({ baseURL: baseURL ?? '' });
  const guest = await context.newPage();
  const addresses: string[] = [];
  guest.on('request', (request) => addresses.push(request.url(), request.headers().referer ?? ''));
  const { keyboard } = guest;
  const focused = guest.locator(':focus');
  await guest.goto(link);
  await expect(focused).toHaveAccessibleName('Name');
  await expectAccessible(guest);
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription('Enter your name');

  // The link still works after a reload.
  await guest.reload();
  await expect(focused).toHaveAccessibleName('Name');
  await keyboard.type(GRACE.name);
  await keyboard.press('Tab');
  await keyboard.type(ADA.email);
  await keyboard.press('Tab');
  await keyboard.type(GRACE.password);
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Email');
  await expect(focused).toHaveAccessibleDescription(/^This email has an account/);
  await expectAccessible(guest);
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type(GRACE.email);
  await keyboard.press('Enter');

  await expect(menuButton(guest, GRACE)).toBeVisible();
  await expect(guest).toHaveURL('/');
  const stored = await guest.evaluate(() =>
    JSON.stringify([history.state, sessionStorage, localStorage]),
  );
  expect(stored).not.toContain(token);
  expect(addresses.filter((address) => address.includes(token))).toEqual([]);
  await guest.goBack();
  expect(guest.url()).toBe('about:blank');

  await guest.goto('/');
  await menuButton(guest, GRACE).click();
  await guest.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(guest).toHaveURL('/sign-in');
  await signIn(guest, GRACE);
  await expect(menuButton(guest, GRACE)).toBeVisible();

  await guest.goto(link);
  await expect(title(guest, 'This invite was already used')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Go to Sisyphus' })).toBeVisible();
  await expectAccessible(guest);
});

test('lets someone who is signed in sign out and use the invite', async ({ page, context }) => {
  await createAccount(page);
  const link = await createInvite(page);
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const otherTab = await context.newPage();
  await otherTab.goto('/');
  await page.goto(link);
  await expect(title(page, 'You’re already signed in')).toBeVisible();
  await expect(page.getByText(`Signed in as ${ADA.email}`)).toBeVisible();
  await expect(focused).toHaveText('Go to Sisyphus');
  await expectAccessible(page);

  await page.route('**/auth/sign-out', (route) => route.abort('connectionrefused'));
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await expect(focused).toHaveText('Sign out and use the invite');
  await expectAccessible(page);
  await page.unroute('**/auth/sign-out');
  await keyboard.press('Enter');

  await expect(title(page, 'Create your account')).toBeVisible();
  await expect(otherTab).toHaveURL('/sign-in');
  await fillInAccount(page, GRACE);
  await keyboard.press('Enter');
  for (const tab of [page, otherTab]) await expect(menuButton(tab, GRACE)).toBeVisible();
});

test('explains that the invite was revoked while someone was typing', async ({ page, browser, baseURL }) => {
  await createAccount(page);
  await using context = await browser.newContext({ baseURL: baseURL ?? '' });
  const guest = await context.newPage();
  await guest.goto(await createInvite(page));
  await fillInAccount(guest, GRACE);

  await page.goto('/members');
  await page.getByRole('button', { name: /^Revoke/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Revoke/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await guest.keyboard.press('Enter');
  await expect(title(guest, 'This invite was revoked')).toBeFocused();
  await expectAccessible(guest);
});

test('checks every link that opens in the same tab, also after the server was unreachable', async ({ page }) => {
  await createAccount(page);
  const link = await createInvite(page);
  await page.context().clearCookies();
  await page.route('**/auth/invite/check', (route) => route.abort('connectionrefused'));
  await page.goto(link);
  await expect(title(page, 'Sisyphus can’t open')).toBeVisible();
  await page.unroute('**/auth/invite/check');
  await expectAccessible(page);

  const check = Promise.withResolvers<undefined>();
  await page.route('**/auth/invite/check', async (route) => {
    await check.promise;
    await route.continue();
  });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(title(page, 'Checking your invite…')).toBeVisible();
  await expectAccessible(page);
  check.resolve(undefined);
  await expect(title(page, 'Create your account')).toBeVisible();

  // Only what's after the `#` changes, so the browser doesn't load the page again.
  await page.goto(`${link}x`);
  await expect(title(page, 'This link doesn’t work')).toBeFocused();
  await expectAccessible(page);
  await page.goto(link);
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/sign-in');
  await page.goBack();
  await expect(title(page, 'Create your account')).toBeVisible();
});
