import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, createInvite, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';

test('shows everyone to admins and members, opened with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createInvite(page, 'Contractor');
  await inviteGrace(page);

  for (const you of [ADA, GRACE]) {
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await signIn(page, you);
    await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
    for (const key of ['Tab', 'Tab', 'Enter']) await page.keyboard.press(key);
    await expect(page.locator(':focus')).toHaveText('Settings');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveText('Members');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL('/members');
    const label = (person: typeof ADA) => person.name + (person === you ? ' (you)' : '') + person.email;
    await expect(page.getByRole('list').first().getByRole('listitem')).toHaveText([`AL${label(ADA)}Admin`, `GH${label(GRACE)}Member`]);
    await expect(page.getByRole('heading', { name: 'Open invites' })).toHaveCount(you === ADA ? 1 : 0);
    await expect(page.getByText('Contractor')).toHaveCount(you === ADA ? 1 : 0);
    await expectAccessible(page);
  }
});

test('revokes an invite with the keyboard alone, and keeps the focus where someone is', async ({ page }) => {
  await createAccount(page);
  await createInvite(page, 'Contractor');
  await createInvite(page, 'Ana, design');
  await page.goto('/members');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const revokeAna = page.getByRole('button', { name: 'Revoke Ana, design Expires in 7 days Member' });
  await expect(revokeAna).toBeVisible();
  await expectAccessible(page);
  for (let press = 0; press < 4; press++) await keyboard.press('Tab');
  await expect(revokeAna).toBeFocused();

  await keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Revoke this invite?' });
  await expect(dialog).toHaveAccessibleDescription(/^The link for “Ana, design” stops working/);
  await expect(focused).toHaveText('Cancel');
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(revokeAna).toBeFocused();

  // The server takes its time, and then the connection breaks.
  let fail!: () => void;
  const failure = new Promise<void>((resolve) => (fail = resolve));
  await page.route('**/graphql', async (route) => {
    await failure;
    await route.abort('connectionrefused');
  });
  for (const key of ['Enter', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveText('Revoking…');
  // Chromium lets a page refuse only the first Escape, unless the dialog says otherwise.
  for (let press = 0; press < 3; press++) await keyboard.press('Escape');
  await expect(focused).toHaveText('Revoking…');
  // Browsers that don't know that attribute close it, and the page opens it again.
  await dialog.evaluate((element) => {
    element.removeAttribute('closedby');
    element.addEventListener('close', () => (element.dataset.closed = 'yes'));
  });
  for (let press = 0; press < 3; press++) await keyboard.press('Escape');
  await expect(dialog).toHaveAttribute('data-closed', 'yes');
  await expect(focused).toHaveText('Revoking…');
  fail();
  await expect(dialog.getByRole('alert')).toContainText('Can’t reach the server');
  await expectAccessible(page);
  await page.unroute('**/graphql');

  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveText('Open invites');
  await expect(page.getByRole('button', { name: /^Revoke/ })).toHaveCount(1);
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName(/^Revoke Contractor/);
});

test('never cuts off anything but the note of an invite, on a small phone', async ({ page }) => {
  await createAccount(page);
  await createInvite(page, 'W'.repeat(100));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/members');
  const row = page.getByRole('listitem').filter({ hasText: 'WWW' });
  for (const part of [row.getByText('Expires in 7 days'), row.getByText('Member'), row.getByRole('button')]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  await row.getByRole('button').click();
  // The window has room for all of it.
  const isWider = (element: Element) => element.scrollWidth > element.clientWidth;
  expect(await page.getByRole('dialog').evaluate(isWider)).toBe(false);
  expect(await page.locator('html').evaluate(isWider)).toBe(false);
});

test('creates an invite with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await page.goto('/members');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await expect(page.getByText(/^No open invites/)).toBeVisible();
  for (const key of ['Tab', 'Tab', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName('Member');
  await keyboard.press('ArrowRight');
  await expect(focused).toHaveAccessibleName('Admin');
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName(/^Expires 7 days, until/);
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName(/^1 day,/);
  await expectAccessible(page);
  // Closes only the list.
  await keyboard.press('Escape');
  await expect(page.getByRole('menu')).toBeHidden();
  await expect(focused).toHaveAccessibleName(/^Expires 7 days, until/);
  // The list moves the focus a moment after each key.
  for (const [key, days] of [['Enter', 1], ['ArrowDown', 7], ['ArrowUp', 1]] as const) {
    await keyboard.press(key);
    await expect(focused).toHaveAccessibleName(new RegExp(`^${days.toString()} days?,`));
  }
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName(/^Expires 1 day, until/);
  await keyboard.press('Tab');
  await keyboard.type('x'.repeat(101));
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleDescription('Use up to 100 characters, on one line');
  await expectAccessible(page);
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('Ana, design');
  await keyboard.press('Enter');

  const dialog = page.getByRole('dialog', { name: 'Your invite link is ready' });
  await expect(dialog).toHaveAccessibleDescription(/creates one admin account/);
  await expect(focused).toHaveAccessibleName('Invite link');
  await expectAccessible(page);
  for (let press = 0; press < 3; press++) await keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  // The link is selected from the start.
  await keyboard.press('ControlOrMeta+c');
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveText('Invite people');
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana, design' })).toContainText('Expires tomorrowAdmin');
});

for (const hostname of ['127.0.0.1', 'sisyphus.test']) {
  test.describe(`at http://${hostname}`, () => {
    test.use({ hostname });

    test('copies the link of an invite', async ({ page }) => {
      await createAccount(page);
      await page.goto('/members?invite=true');
      expect(await page.evaluate(() => isSecureContext)).toBe(hostname === '127.0.0.1');
      await page.getByRole('button', { name: 'Create link' }).click();
      const link = await page.getByRole('textbox', { name: 'Invite link' }).inputValue();
      expect(link).toMatch(new RegExp(`^http://${hostname}:\\d+/invite#.{20}`));
      // Outside the window, which stays open.
      await page.mouse.click(5, 5);
      await page.getByRole('button', { name: 'Copy' }).click();
      await expect(page.locator(':focus')).toHaveText('Copied');
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
      expect(page.url() + (await page.content())).not.toContain(link.split('#')[1] ?? link);

      // Pasting shows what was really copied.
      await page.getByRole('button', { name: 'Invite people' }).click();
      await page.getByLabel('Note (optional)').focus();
      await page.keyboard.press('ControlOrMeta+v');
      await expect(page.getByLabel('Note (optional)')).toHaveValue(link);
    });
  });
}
