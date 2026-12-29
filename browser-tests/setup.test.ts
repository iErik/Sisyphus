import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, fillInSetup } from './accounts.ts';
import { test } from './installation.ts';

test('sets up a new installation with the keyboard alone', async ({ page, baseURL }) => {
  await page.goto('/somewhere');
  await expect(page).toHaveURL('/setup');
  await expect(page.getByLabel('Public address')).toHaveValue(baseURL ?? '');

  const { keyboard } = page;
  const focused = page.locator(':focus');
  await expect(focused).toHaveAccessibleName('Name');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Name');
  await expect(focused).toHaveAccessibleDescription('Enter your name');
  await expectAccessible(page);

  await keyboard.type(ADA.name);
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Email');
  await keyboard.type(ADA.email);
  await keyboard.press('Tab');
  await keyboard.type(ADA.password);
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Show password');
  await keyboard.press('Space');
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Public address');
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Create account');
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
  await expect(page).toHaveURL('/');
  await expect(focused).toHaveText('Create your first project');
  await expectAccessible(page);
  await keyboard.press('Tab');
  await expect(focused).toHaveText('Invite people');
  await keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Invite someone' })).toBeVisible();
  await keyboard.press('Escape');
  await expect(page).toHaveURL('/members');
  await expect(focused).toHaveText('Invite people');

  // The browser got the session, and setup is gone.
  const session = await page.request.get('/auth/session');
  expect(await session.json()).toMatchObject({ account: { email: ADA.email, role: 'admin' } });
  await page.goto('/setup');
  await expect(page).toHaveURL('/');
});

test('keeps what was typed when the server is unreachable, and opens once it is back', async ({ page }) => {
  await fillInSetup(page);
  await page.route('**/auth/setup', (route) => route.abort('connectionrefused'));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await expect(page.getByLabel('Name')).toHaveValue(ADA.name);
  await expect(page.getByRole('textbox', { name: 'Password' })).toHaveValue(ADA.password);

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sisyphus can’t open' })).toBeVisible();
  await page.unroute('**/auth/setup');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Name')).toBeVisible();
});
