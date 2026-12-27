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
  for (let press = 0; press < 3; press++) await keyboard.press('Tab');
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
