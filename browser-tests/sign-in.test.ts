import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount } from './accounts.ts';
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
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(ADA.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
  await expect(page).toHaveURL('/?view=board');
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
