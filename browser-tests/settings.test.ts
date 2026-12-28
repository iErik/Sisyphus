import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount } from './accounts.ts';
import { test } from './installation.ts';

const menuButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `account menu for ${name}` });
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Name' });

test('changes your name with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await expect(menuButton(page, ADA.name)).toBeVisible();
  const { keyboard } = page;
  const focused = page.locator(':focus');
  for (const key of ['Tab', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveText('Settings');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/settings');
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await expect(focused).toHaveAccessibleName(/account menu/);
  await expectAccessible(page);

  await keyboard.press('Tab');
  await expect(focused).toHaveValue(ADA.name);
  await keyboard.press('ControlOrMeta+a');
  await keyboard.press('Backspace');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription('Enter your name');
  await expectAccessible(page);

  await keyboard.type('Ada King');
  await keyboard.press('Tab');
  await expect(focused).toHaveText('Save changes');
  await keyboard.press('Enter');
  await expect(menuButton(page, 'Ada King')).toBeVisible();
  // A button that can't be pressed any more would lose the focus.
  await expect(focused).toHaveText('Save changes');
  await expect(nameField(page)).toHaveAccessibleDescription('Saved');
  await expectAccessible(page);

  await page.reload();
  await expect(nameField(page)).toHaveValue('Ada King');
});

test('shows a new name in every tab, without loading them again', async ({ page, context }) => {
  await createAccount(page);
  const members = await context.newPage();
  await members.goto('/members');
  await expect(members.getByRole('listitem')).toContainText(`${ADA.name} (you)`);
  const typing = await context.newPage();
  await typing.goto('/settings');
  await nameField(typing).fill('Half a na');

  const open = async (name: string) => {
    await menuButton(page, '').click();
    await page.getByRole('menuitem', { name }).click();
    // The menu gives the focus back a moment after it closes, which could be just before Enter.
    await expect(menuButton(page, '')).toBeFocused();
  };
  await open('Members');
  await expect(page.getByRole('listitem')).toContainText(`${ADA.name} (you)`);
  await open('Settings');
  await nameField(page).fill('Ada King');
  await nameField(page).press('Enter');
  await expect(members.getByRole('listitem')).toContainText(`Ada King (you)${ADA.email}`);
  for (const tab of [page, members, typing]) await expect(menuButton(tab, 'Ada King')).toBeVisible();
  await expect(nameField(typing)).toHaveValue('Half a na');

  // This tab loaded the list before the change.
  await open('Members');
  await expect(page.getByRole('listitem')).toContainText('Ada King (you)');
});

test('fits on a small phone, also with a long name', async ({ page }) => {
  await createAccount(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/settings');
  await nameField(page).fill('W'.repeat(100));
  await nameField(page).press('Enter');
  await expect(nameField(page)).toHaveAccessibleDescription('Saved');
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeInViewport({ ratio: 1 });
  expect(await page.locator('html').evaluate((html) => html.scrollWidth > html.clientWidth)).toBe(false);
});
