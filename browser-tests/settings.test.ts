import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, signIn } from './accounts.ts';
import { test } from './installation.ts';

const menuButton = (page: Page, name: string) =>
  page.getByRole('button', { name: `account menu for ${name}` });
const textField = (page: Page, name: string) => page.getByRole('textbox', { name });
const NEW = { email: 'king@example.com', password: 'roll it down again' };
const nameField = (page: Page) => page.getByRole('textbox', { name: 'Name' });

test('changes your name with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await expect(menuButton(page, ADA.name)).toBeVisible();
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await menuButton(page, ADA.name).focus();
  await keyboard.press('Enter');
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

test('changes your email and password with the keyboard alone, and signs in with both', async ({ page, browser, baseURL }) => {
  await createAccount(page);
  await page.goto('/settings');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Change email' }).focus();
  await keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Change your email');
  await expect(focused).toHaveAccessibleName('New email');
  await expectAccessible(page);
  await keyboard.type(NEW.email);
  await keyboard.press('Tab');
  await keyboard.type('a wrong password');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription('This isn’t your current password.');
  await expect(focused).toHaveAccessibleName('Current password');
  await expectAccessible(page);
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type(ADA.password);
  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveText('Change email');
  await expect(page.getByRole('alert')).toContainText('Your email was changed.');
  await expect(page.getByText(NEW.email)).toBeVisible();
  await expectAccessible(page);

  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Change your password');
  await expect(focused).toHaveAccessibleName('Current password');
  await expectAccessible(page);
  await keyboard.type(ADA.password);
  for (const name of ['Show password', 'New password']) {
    await keyboard.press('Tab');
    await expect(focused).toHaveAccessibleName(name);
  }
  await keyboard.type(NEW.password);
  // Clicking outside keeps what someone typed.
  await page.mouse.click(5, 5);
  await textField(page, 'New password').press('Enter');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveText('Change password');
  await expect(page.getByRole('alert')).toContainText('your other devices were signed out');
  await expectAccessible(page);

  const device = await browser.newPage({ baseURL });
  await device.goto('/sign-in');
  await signIn(device, NEW);
  await expect(menuButton(device, ADA.name)).toBeVisible();
  await device.close();
});

test('shows a new email in every tab, without loading them again', async ({ page, context }) => {
  await createAccount(page);
  const members = await context.newPage();
  await members.goto('/members');
  await expect(members.getByRole('listitem')).toContainText(ADA.email);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Change email' }).click();
  await textField(page, 'New email').fill(NEW.email);
  await textField(page, 'Current password').fill(ADA.password);
  await textField(page, 'Current password').press('Enter');
  await expect(members.getByRole('listitem')).toContainText(NEW.email);
  for (const tab of [page, members]) {
    await menuButton(tab, ADA.name).click();
    await expect(tab.getByRole('menu')).toContainText(NEW.email);
  }
});

test('signs out other devices, but no other tab, when the password changes', async ({ page, context, browser, baseURL }) => {
  await createAccount(page);
  const device = await browser.newPage({ baseURL });
  await device.goto('/sign-in');
  await signIn(device);
  await expect(menuButton(device, ADA.name)).toBeVisible();
  const tab = await context.newPage();
  for (const each of [page, tab, device]) await each.goto('/settings');

  await changePassword(page);
  await expect(page.getByRole('alert')).toContainText('your other devices were signed out');
  await nameField(tab).fill('Ada King');
  await nameField(tab).press('Enter');
  await expect(nameField(tab)).toHaveAccessibleDescription('Saved');

  await nameField(device).fill('Ada Noel');
  await nameField(device).press('Enter');
  await expect(device.getByRole('alert')).toHaveText('Your session has ended. Sign in to continue.');
  await signIn(device, { password: NEW.password });
  await expect(device).toHaveURL('/settings');
  await device.close();
});

test('keeps the window open at Escape until the server answers', async ({ page }) => {
  await createAccount(page);
  await page.goto('/settings');
  let fail!: () => void;
  const failure = new Promise<void>((resolve) => (fail = resolve));
  await page.route('**/graphql', async (route) => {
    await failure;
    await route.abort('connectionrefused');
  });
  await changePassword(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Changing password…')).toBeVisible();
  for (let press = 0; press < 3; press++) await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  fail();
  await expect(dialog.getByRole('alert')).toContainText('Can’t reach the server');
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator(':focus')).toHaveText('Change password');
});

test('fits the windows and shows the message on a small phone', async ({ page }) => {
  await createAccount(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/settings');
  const isTooWide = (element: Element) => element.scrollWidth > element.clientWidth;
  for (const name of ['Change email', 'Change password']) {
    await page.getByRole('button', { name }).click();
    const dialog = page.getByRole('dialog');
    const main = dialog.getByRole('button', { name });
    // A label that doesn't fit breaks into two lines, which the button is too low for.
    expect(await main.evaluate((element) => element.scrollHeight <= element.clientHeight)).toBe(true);
    expect(await dialog.evaluate(isTooWide)).toBe(false);
    await page.keyboard.press('Escape');
  }
  expect(await page.locator('html').evaluate(isTooWide)).toBe(false);
  await changePassword(page);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
});

async function changePassword(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Change password' }).click();
  await textField(page, 'Current password').fill(ADA.password);
  await textField(page, 'New password').fill(NEW.password);
  await textField(page, 'New password').press('Enter');
}
