import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, menuButton, signIn } from './accounts.ts';
import { test } from './installation.ts';

test('signs in with the keyboard alone, and opens the page someone wanted', async ({ page, context }) => {
  await createAccount(page);
  await context.clearCookies();
  await page.goto('about:blank');
  await page.goto('/somewhere?view=board');
  await expect(page).toHaveURL('/sign-in?return=%2Fsomewhere%3Fview%3Dboard');

  const { keyboard } = page;
  const focused = page.locator(':focus');
  await expect(focused).toHaveAccessibleName('Email');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription(/^Enter a full email address/);
  await expectAccessible(page);

  await keyboard.type(ADA.email);
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Password');
  await keyboard.type(`${ADA.password}!`);
  await keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
  await expect(page.getByLabel('Email')).toHaveValue(ADA.email);
  await keyboard.press('Backspace');
  await keyboard.press('Enter');
  await expect(page.getByText('Page not found')).toBeVisible();
  await expect(page).toHaveURL('/somewhere?view=board');

  await page.goBack();
  await expect(page).toHaveURL('about:blank');
});

test('ignores a link that leads to another website after signing in', async ({ page, context }) => {
  await createAccount(page);
  await context.clearCookies();
  await page.goto('/sign-in?return=%2F%2Fevil.example%2Fprojects');
  await signIn(page);
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
  await expect(page).toHaveURL('/');
});

test('says when there were too many attempts', async ({ page, context }) => {
  await createAccount(page);
  await context.clearCookies();
  await page.goto('/sign-in');
  // The server allows 5 a minute.
  for (const status of [401, 401, 401, 401, 401, 429]) {
    const answer = page.waitForResponse('**/auth/sign-in');
    await signIn(page, { password: 'wrong' });
    expect((await answer).status()).toBe(status);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  }
  await expect(page.getByRole('alert')).toHaveText('Too many attempts. Wait 15 minutes, then try again.');
});

test('keeps what was typed when the server is unreachable', async ({ page, context }) => {
  await createAccount(page);
  await context.clearCookies();
  await page.goto('/sign-in');
  await page.route('**/auth/sign-in', (route) => route.abort('connectionrefused'));
  await signIn(page);
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await page.unroute('**/auth/sign-in');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
});

test('leads to sign-in and back when the session ends while someone works', async ({ page, context }) => {
  await createAccount(page);
  await page.goto('/?view=board');
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();

  // No page shows anything yet that needs an account, so this changes the question.
  await page.route('**/graphql', (route) =>
    route.continue({ postData: JSON.stringify({ query: '{ accounts { name } }' }) }),
  );
  await context.clearCookies();
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toHaveText('Your session has ended. Sign in to continue.');
  await expectAccessible(page);

  await page.unroute('**/graphql');
  await signIn(page);
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
  await expect(page).toHaveURL('/?view=board');
});

test('shows no error while it finds out that the session ended', async ({ page, context }) => {
  await createAccount(page);
  const answer = Promise.withResolvers<undefined>();
  await page.route('**/auth/session', async (route) => {
    await answer.promise;
    await route.continue();
  });
  await context.clearCookies();
  const isAsking = page.waitForRequest('**/auth/session');
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Members' }).click();
  await isAsking;
  // Time in which an error could show up.
  await page.waitForTimeout(300);
  await expect(page.getByText('Loading people…')).toBeVisible();
  await expect(page.getByText('Loading invites…')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  answer.resolve(undefined);
  await expect(page.getByRole('alert')).toHaveText('Your session has ended. Sign in to continue.');
  await expect(page).toHaveURL('/sign-in?return=%2Fmembers');
});

test("doesn't take an unreachable server for being signed out", async ({ page }) => {
  await createAccount(page);
  await page.route('**/auth/session', (route) => route.abort('connectionrefused'));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await page.unroute('**/auth/session');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
});
