import { expect } from '@playwright/test';
import { ADA, createAccount, createInvite, createResetLink, fillInSetup, GRACE, inviteGrace, signIn } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject, createStatus } from './projects.ts';

test('keeps text readable before someone is in the app', async ({ page }) => {
  await fillInSetup(page);
  await expectReadable(page);
  await page.getByLabel('Email').fill('ada');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await expectReadable(page);

  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
  await expectReadable(page);

  await page.context().clearCookies();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectReadable(page);
});

test('keeps text readable in the settings, on the members page and in its windows', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push the boulder');
  await createInvite(page, 'Contractor');
  await createResetLink(page, ADA.email);

  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Change email' })).toBeVisible();
  await expectReadable(page);
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByText('because this project already has issues')).toBeVisible();
  await expectReadable(page);

  await page.goto('/members');
  await expect(page.getByText('Contractor')).toBeVisible();
  await expect(page.getByText('Reset link expires')).toBeVisible();
  await page.getByRole('button', { name: /^Revoke Contractor/ }).hover();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Invite people' }).click();
  await expect(page.getByRole('dialog', { name: 'Invite someone' })).toBeVisible();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  await page.getByRole('button', { name: 'Copied' }).hover();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: /^Revoke Contractor/ }).click();
  await expect(page.getByRole('button', { name: 'Revoke invite' })).toBeVisible();
  await expectReadable(page);

  await inviteGrace(page);
  await page.goto('/sign-in?return=/projects/BLDR/settings');
  await signIn(page, GRACE);
  await expect(page.getByText('Only admins can change project settings.')).toBeVisible();
  await expectReadable(page);
});

test('keeps menus and small windows readable, with no hard edge below the top bar', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createProject(page, 'Homelab', 'LAB');

  // Project menu, its highlighted item, and the dimmed page below the top bar.
  await page.goto('/projects/BLDR/settings');
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  const projectMenu = page.getByRole('dialog', { name: 'Project menu' });
  await expect(projectMenu).toBeVisible();
  await expectReadable(page, projectMenu);
  await page.keyboard.press('ArrowDown');
  await expectReadable(page, projectMenu);

  // Right across the top-15 (60px) boundary of the dimmed overlay, over the page's blue light.
  const shot = (await page.screenshot({ scale: 'css' })).toString('base64');
  const maxStep = await page.evaluate(async (picture) => {
    const bytes = Uint8Array.from(atob(picture), (character) => character.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const canvas = new OffscreenCanvas(image.width, image.height).getContext('2d');
    if (!canvas) throw new Error('This browser can’t read pixels.');
    canvas.drawImage(image, 0, 0);
    const { data } = canvas.getImageData(490, 56, 1, 9);
    let biggest = 0;
    for (let y = 1; y < 9; y++) {
      for (let channel = 0; channel < 3; channel++) {
        biggest = Math.max(biggest, Math.abs((data[y * 4 + channel] ?? 0) - (data[(y - 1) * 4 + channel] ?? 0)));
      }
    }
    return biggest;
  }, shot);
  // 8-bit blending can round by 1-2; a flat dark overlay would jump by ~20 across the blue light.
  expect(maxStep).toBeLessThanOrEqual(2);

  // New project small window.
  await projectMenu.getByRole('option', { name: 'New project' }).click();
  await expect(page.getByRole('dialog', { name: 'New project' })).toBeVisible();
  await expectReadable(page);
  await page.keyboard.press('Escape');

  // Avatar menu with keyboard-highlighted item.
  await page.getByRole('button', { name: /account menu/ }).click();
  const avatarMenu = page.getByRole('menu');
  await expect(avatarMenu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expectReadable(page, avatarMenu);
  await page.keyboard.press('Escape');

  // Person menu and expiry dropdown menu inside InviteWindow.
  await page.goto('/members');
  await page.getByRole('button', { name: /^Actions for Ada/ }).click();
  const personMenu = page.getByRole('menu');
  await expect(personMenu).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expectReadable(page, personMenu);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Invite people' }).click();
  await page.getByRole('button', { name: /^Expires/ }).click();
  const expiryMenu = page.getByRole('menu');
  await expect(expiryMenu).toBeVisible();
  await expectReadable(page, expiryMenu);
});

test('keeps tooltips and strips readable', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  const longStatus = 'Waiting for someone to review changes';
  await createStatus(page, 'BLDR', longStatus);

  // Tooltip and ConnectionStrip on the board.
  await page.goto('/projects/BLDR');
  await page.getByText(longStatus).hover();
  const tooltip = page.getByRole('tooltip');
  await expect(tooltip).toBeVisible();
  await expectReadable(page, tooltip);

  await page.route('**/graphql', (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const connectionAlert = page.getByRole('alert').filter({ hasText: 'Can’t reach the server' });
  await expect(connectionAlert).toBeVisible();
  const connectionStrip = connectionAlert.locator('..');

  // In a short window, the board scrolls behind the warning without showing through it.
  await page.setViewportSize({ width: 960, height: 300 });
  await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
  });
  const board = page.getByRole('region', { name: 'Board' });
  const stripBottom = await connectionStrip.evaluate((strip) => strip.getBoundingClientRect().bottom);
  expect(await board.evaluate((element) => element.getBoundingClientRect().top)).toBeLessThan(stripBottom);
  await expect(connectionStrip).toHaveCSS('background-color', /^rgb\(/);
  await expectReadable(page, connectionStrip);
  await page.unroute('**/graphql');

  // ArchivedStrip on an archived project.
  await page.goto('/projects/BLDR/settings');
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('dialog', { name: 'Archive Boulder?' }).getByRole('button', { name: 'Archive project' }).click();
  const archivedText = page.getByText('This project is archived.');
  await expect(archivedText).toBeVisible();
  await expectReadable(page, archivedText.locator('../..'));
});

test('keeps the board, list and panel readable in the new style', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push the boulder', 'In progress');
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  const board = page.getByRole('region', { name: 'Board' });
  const statuses = page.getByRole('list', { name: 'Statuses' });
  const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
  const listButton = page.getByRole('button', { name: 'List', exact: true });
  const boardButton = page.getByRole('button', { name: 'Board', exact: true });

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projects/BLDR');
  await expect(board.getByText('Push the boulder')).toBeVisible();
  await expectReadable(page);

  await listButton.click();
  await expect(statuses).toBeVisible();
  await expect(page.getByRole('link', { name: /BLDR-1/ })).toBeVisible();
  await listButton.hover();
  await expectReadable(page);
  const tile = statuses.getByRole('button', { name: 'In progress 1', exact: true });
  await tile.hover();
  await expectReadable(page);
  const row = page.getByRole('link', { name: /BLDR-1/ });
  await row.hover();
  await row.click();
  await expect(panel.getByRole('heading', { name: 'Push the boulder' })).toBeVisible();
  await expect(panel.getByText('In progress', { exact: true })).toBeVisible();
  await expectReadable(page);

  await page.setViewportSize({ width: 960, height: 640 });
  await listButton.hover();
  await expectReadable(page);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expectReadable(page);
  await boardButton.click();
  await expect(board.getByText('Push the boulder')).toBeVisible();
  await expectReadable(page);
});

const STATUS_COLORS = ['GRAY', 'BLUE', 'ORANGE', 'PURPLE', 'GREEN', 'PINK', 'RED', 'YELLOW'] as const;

for (const color of STATUS_COLORS) {
  test(`keeps the ${color.toLowerCase()} status readable in cards, rows and the panel`, async ({ page }) => {
    await createAccount(page);
    await createProject(page, 'Boulder', 'BLDR');
    await createStatus(page, 'BLDR', 'Checking', color);
    await createIssue(page, 'BLDR', 'Push the boulder', 'Checking');
    const board = page.getByRole('region', { name: 'Board' });
    const column = page.getByRole('region', { name: /^Checking/ });
    const statuses = page.getByRole('list', { name: 'Statuses' });
    const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
    const listButton = page.getByRole('button', { name: 'List', exact: true });
    const boardButton = page.getByRole('button', { name: 'Board', exact: true });

    for (const [width, height] of [
      [1440, 900],
      [960, 640],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/projects/BLDR');
      await expect(board).toBeVisible();
      await column.scrollIntoViewIfNeeded();
      await expect(column.getByText('Push the boulder')).toBeVisible();
      await expectReadable(page);

      await page.goto('/projects/BLDR/issue/BLDR-1');
      await expect(panel.getByRole('heading', { name: 'Push the boulder' })).toBeVisible();
      await expect(panel.getByText('Checking', { exact: true })).toBeVisible();
      await column.scrollIntoViewIfNeeded();
      await expectReadable(page);

      await listButton.click();
      await expect(statuses).toBeVisible();
      await expect(page.getByRole('link', { name: /BLDR-1/ })).toBeVisible();
      await listButton.hover();
      await expectReadable(page);
      await boardButton.click();
      await expect(board).toBeVisible();
    }
  });
}
