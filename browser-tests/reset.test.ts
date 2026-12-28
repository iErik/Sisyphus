import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, createResetLink, GRACE, inviteGrace, menuButton, signIn } from './accounts.ts';
import { test } from './installation.ts';

const NEW_PASSWORD = 'let it roll down again';
const CHANGED = 'Your password was changed. Sign in with the new one.';
const title = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
const newPassword = (page: Page) => page.getByRole('textbox', { name: 'New password' });

test('sets a new password with the keyboard alone, and signs in with it', async ({ page }) => {
  await createAccount(page);
  const link = await createResetLink(page, ADA.email);
  const token = new URL(link).hash.slice(1);
  await page.context().clearCookies();
  const sent: string[] = [];
  page.on('request', (request) => {
    const isForLink = new URL(request.url()).pathname.startsWith('/auth/reset-link/');
    sent.push(request.url(), JSON.stringify(request.headers()), (!isForLink && request.postData()) || '');
  });
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await page.goto('about:blank');
  await page.goto(link);
  await expect(focused).toHaveAccessibleName('New password');
  await expect(page.getByLabel('Account')).toHaveValue(ADA.email);
  await expectAccessible(page);
  await keyboard.type('short');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('New password');
  await expect(focused).toHaveAccessibleDescription('At least 12 characters. This one has 5.');
  await expectAccessible(page);

  // The link still works after a reload.
  await page.reload();
  await expect(focused).toHaveAccessibleName('New password');
  await keyboard.type(NEW_PASSWORD);
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/sign-in');
  await expect(page.getByRole('alert')).toHaveText(CHANGED);
  await expect(focused).toHaveAccessibleName('Email');
  await expectAccessible(page);
  const stored = await page.evaluate(() => JSON.stringify([history.state, sessionStorage, localStorage]));
  expect(stored).not.toContain(token);

  await signIn(page, ADA);
  await expect(page.getByText('Wrong email or password.')).toBeVisible();
  await signIn(page, { ...ADA, password: NEW_PASSWORD });
  await expect(menuButton(page, ADA)).toBeVisible();
  expect(sent.filter((text) => text.includes(token))).toEqual([]);

  // The message belongs to that one visit of the sign-in page.
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(title(page, 'Sign in')).toBeVisible();
  await expect(page.getByRole('alert')).toBeHidden();
  await page.goBack();
  expect(page.url()).toBe('about:blank');

  await page.goto(link);
  await expect(title(page, 'This link was already used')).toBeFocused();
  await expectAccessible(page);
});

test('leads from the members page to signing in with a new password', async ({ page, browser, baseURL }) => {
  await createAccount(page);
  await inviteGrace(page);
  await page.goto('/sign-in');
  await signIn(page, ADA);
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Members' }).click();
  await page.getByRole('button', { name: `Actions for ${GRACE.name}, ${GRACE.email}` }).click();
  await page.getByRole('menuitem', { name: 'Create reset link' }).click();
  const link = await page.getByRole('textbox', { name: 'Reset link' }).inputValue();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText(/^Reset link expires/)).toBeVisible();

  await using context = await browser.newContext({ baseURL: baseURL ?? '' });
  const guest = await context.newPage();
  await guest.goto(link);
  await newPassword(guest).fill(NEW_PASSWORD);
  await guest.keyboard.press('Enter');
  await expect(guest.getByRole('alert')).toHaveText(CHANGED);
  await signIn(guest, { ...GRACE, password: NEW_PASSWORD });
  await expect(menuButton(guest, GRACE)).toBeVisible();

  // The admin sees that the link is gone, and stays signed in.
  await page.reload();
  await expect(page.getByRole('button', { name: `Actions for ${GRACE.name}, ${GRACE.email}` })).toBeVisible();
  await expect(page.getByText(/^Reset link expires/)).toBeHidden();
});

test('signs the account out in every tab, and in other browsers', async ({ page, context, browser, baseURL }) => {
  await createAccount(page);
  await using elsewhere = await browser.newContext({ baseURL: baseURL ?? '' });
  const otherBrowser = await elsewhere.newPage();
  await otherBrowser.goto('/sign-in');
  await signIn(otherBrowser);
  await expect(menuButton(otherBrowser, ADA)).toBeVisible();
  const otherTab = await context.newPage();
  await otherTab.goto('/members');
  await expect(menuButton(otherTab, ADA)).toBeVisible();

  await page.goto(await createResetLink(page, ADA.email));
  await newPassword(page).fill(NEW_PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(CHANGED);
  await expect(otherTab).toHaveURL('/sign-in');
  await otherBrowser.goto('/members');
  await expect(title(otherBrowser, 'Sign in')).toBeVisible();

  // The next session that ends says so, and nothing about the password.
  await signIn(page, { ...ADA, password: NEW_PASSWORD });
  await expect(menuButton(page, ADA)).toBeVisible();
  await context.clearCookies();
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Members' }).click();
  await expect(page.getByRole('alert')).toHaveText('Your session has ended. Sign in to continue.');
});

test('leaves the session of someone who signs in with another account in the meantime', async ({ page, context }) => {
  await createAccount(page);
  const link = await createResetLink(page, ADA.email);
  await inviteGrace(page);
  await page.goto(link);
  await newPassword(page).fill(NEW_PASSWORD);
  const save = Promise.withResolvers<undefined>();
  await page.route('**/auth/reset-link/use', async (route) => {
    await save.promise;
    await route.continue();
  });
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Saving new password…' })).toBeVisible();

  const otherTab = await context.newPage();
  await otherTab.goto('/sign-in');
  await signIn(otherTab, GRACE);
  await expect(menuButton(otherTab, GRACE)).toBeVisible();
  await expect(title(page, 'You’re already signed in')).toBeVisible();
  await expect(page.getByText(`Signed in as ${GRACE.email}`)).toBeVisible();
  await expectAccessible(page);
  await otherTab.goto('/settings');
  await otherTab.getByLabel('Name').fill('Grace B');
  save.resolve(undefined);
  // The password is saved, and nobody claims that Grace is signed out.
  await expect(page).toHaveURL('/');
  await expect(menuButton(page, GRACE)).toBeVisible();
  await expect(otherTab.getByLabel('Name')).toHaveValue('Grace B');
});

test('explains that a newer link replaced this one while someone was typing', async ({ page, browser, baseURL }) => {
  await createAccount(page);
  await using context = await browser.newContext({ baseURL: baseURL ?? '' });
  const guest = await context.newPage();
  await guest.goto(await createResetLink(page, ADA.email));
  await newPassword(guest).fill(NEW_PASSWORD);
  const newest = await createResetLink(page, ADA.email);
  await guest.keyboard.press('Enter');
  await expect(title(guest, 'This link was revoked')).toBeFocused();
  await expectAccessible(guest);

  // Only what's after the `#` changes, so the browser doesn't load the page again.
  await guest.goto(`${newest}x`);
  await expect(title(guest, 'This link doesn’t work')).toBeFocused();
  await guest.goto(newest);
  await expect(newPassword(guest)).toBeFocused();
});
