import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, createInvite, createResetLink, GRACE, inviteGrace, menuButton, signIn } from './accounts.ts';
import { test } from './installation.ts';

test('shows everyone to admins and members, opened with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createInvite(page, 'Contractor');
  await inviteGrace(page);

  let timesAsked = 0;
  page.on('request', (request) => {
    if (request.postData()?.includes('resetLinks')) timesAsked++;
  });
  for (const you of [ADA, GRACE]) {
    timesAsked = 0;
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await signIn(page, you);
    await expect(page.getByRole('heading', { name: /ready|No projects/ })).toBeVisible();
    await menuButton(page, you).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator(':focus')).toHaveText('Settings');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator(':focus')).toHaveText('Members');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL('/members');
    const label = (person: typeof ADA) => person.name + (person === you ? ' (you)' : '') + person.email;
    await expect(page.getByRole('list').first().getByRole('listitem')).toHaveText([`AL${label(ADA)}Admin`, `GH${label(GRACE)}Member`]);
    await expect(page.getByRole('heading', { name: 'Open invites' })).toHaveCount(you === ADA ? 1 : 0);
    await expect(page.getByText('Contractor')).toHaveCount(you === ADA ? 1 : 0);
    await expect(page.getByRole('button', { name: /^Actions/ })).toHaveCount(you === ADA ? 2 : 0);
    await expectAccessible(page);
    expect(timesAsked).toBe(you === ADA ? 1 : 0);
    // For the member's turn, when nobody may see it.
    if (you === ADA) await createResetLink(page, GRACE.email);
    else await expect(page.getByText(/reset/i)).toHaveCount(0);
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
  for (let press = 0; press < 5; press++) await keyboard.press('Tab');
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
  // This server has no settings for email.
  await expect(dialog.getByText(/email/i)).toHaveCount(0);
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

/** Ends in the app as the admin, on an installation where Grace has an account too. */
async function openWithTwoPeople(page: Page): Promise<void> {
  await createAccount(page);
  await inviteGrace(page);
  await page.goto('/sign-in');
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
}

test('creates, replaces and revokes a reset link with the keyboard alone', async ({ page }) => {
  await openWithTwoPeople(page);
  await page.goto('/members');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const button = page.getByRole('button', { name: `Actions for ${GRACE.name}, ${GRACE.email}` });
  const row = page.getByRole('listitem').filter({ hasText: GRACE.email });
  const dialog = page.getByRole('dialog');
  await expect(button).toBeVisible();
  for (let press = 0; press < 5; press++) await keyboard.press('Tab');
  await expect(button).toBeFocused();

  const links: string[] = [];
  for (const action of ['Create', 'Replace']) {
    await keyboard.press('Enter');
    await expect(focused).toHaveText(`${action} reset link`);
    await expectAccessible(page);
    await keyboard.press('Enter');
    await expect(dialog).toHaveAccessibleName(`Reset link for ${GRACE.name}`);
    await expect(focused).toHaveAccessibleName('Reset link');
    links.push(await focused.inputValue());
    await expectAccessible(page);
    await keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    await keyboard.press('ControlOrMeta+c');
    await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
    await keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await expect(row).toContainText('Reset link expires in 23 hours');
  }
  const [first = '', second = ''] = links;
  expect(first).toMatch(/\/reset#.{20}/);
  expect(second).not.toBe(first);
  expect(page.url() + (await page.content())).not.toContain(second.split('#')[1]);

  for (const key of ['Enter', 'ArrowDown']) await keyboard.press(key);
  await expect(focused).toHaveText('Revoke reset link');
  await keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('Revoke this reset link?');
  await expect(focused).toHaveText('Cancel');
  await expectAccessible(page);
  for (const key of ['Tab', 'Enter']) await keyboard.press(key);
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  await expect(row).not.toContainText('Reset link');
  await page.reload();
  await expect(button).toBeVisible();
  await expect(row).not.toContainText('Reset link');
});

test('has room for a reset link and a long name on a small phone', async ({ page }) => {
  await openWithTwoPeople(page);
  await createResetLink(page, GRACE.email);
  await page.route('**/graphql', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll(GRACE.name, 'W'.repeat(60)) });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/members');
  const row = page.getByRole('listitem').filter({ hasText: 'WWW' });
  const expiry = row.getByText('Reset link expires in 23 hours');
  for (const part of [expiry, row.getByText('Member'), row.getByRole('button')]) {
    await expect(part).toBeInViewport({ ratio: 1 });
  }
  // On one line.
  expect((await expiry.boundingBox())?.height).toBeLessThan(25);
  const isWider = (element: Element) => element.scrollWidth > element.clientWidth;
  await row.getByRole('button').click();
  await expect(page.getByRole('menu')).toBeInViewport({ ratio: 1 });
  expect(await page.locator('html').evaluate(isWider)).toBe(false);
  // The title of the window has room for all of the name.
  await page.getByRole('menuitem', { name: 'Replace reset link' }).click();
  expect(await page.getByRole('dialog', { name: /WWW/ }).evaluate(isWider)).toBe(false);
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
