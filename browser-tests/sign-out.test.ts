import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';

const menuButton = (page: Page) =>
  page.getByRole('button', { name: `AL, account menu for ${ADA.name}` });

async function signOut(page: Page): Promise<void> {
  await menuButton(page).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
}

test('signs out with the keyboard alone, and forgets the page', async ({ page }) => {
  await createAccount(page);
  await page.goto('/somewhere?view=board');
  await expect(menuButton(page)).toBeVisible();

  const { keyboard } = page;
  const focused = page.locator(':focus');
  await keyboard.press('Tab');
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(focused).toHaveText('Settings');
  await expect(page.getByRole('menu')).toContainText(ADA.name + ADA.email);
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(menuButton(page)).toBeFocused();

  for (const item of ['Settings', 'Members']) {
    await keyboard.press('ArrowDown');
    await expect(focused).toHaveText(item);
  }
  await keyboard.press('ArrowDown');
  await expect(focused).toHaveText('Sign out');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Email');
  await expect(page).toHaveURL('/sign-in');
  await expect(page.getByRole('alert')).toBeHidden();

  await page.reload();
  await expect(page).toHaveURL('/sign-in');
});

test('keeps the menu open and says why when signing out fails', async ({ page }) => {
  await createAccount(page);
  await page.route('**/auth/sign-out', (route) => route.abort('connectionrefused'));
  await signOut(page);
  await expect(page.getByRole('menuitem').getByRole('alert')).toContainText('Can’t reach the server');
  await expectAccessible(page);

  await page.unroute('**/auth/sign-out');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/sign-in');
});

test('leads every other tab to sign-in too', async ({ page, context }) => {
  await createAccount(page);
  const otherTab = await context.newPage();
  await otherTab.goto('/somewhere');
  await expect(menuButton(otherTab)).toBeVisible();

  await signOut(page);
  await expect(otherTab).toHaveURL('/sign-in');
  await expect(otherTab.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(otherTab.getByRole('alert')).toBeHidden();
});

test('shows the same person in every tab when someone else signs in', async ({ page, context }) => {
  await createAccount(page);
  await expect(menuButton(page)).toBeVisible();
  await inviteGrace(page);
  const otherTab = await context.newPage();
  await otherTab.goto('/sign-in');
  const waitingTab = await context.newPage();
  await waitingTab.goto('/sign-in');
  await signIn(otherTab, GRACE);
  for (const tab of [page, waitingTab]) {
    await expect(tab.getByRole('button', { name: `GH, account menu for ${GRACE.name}` })).toBeVisible();
  }
});
