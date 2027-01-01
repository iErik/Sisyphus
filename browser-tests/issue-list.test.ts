import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

test('shows a project’s issues in groups, which this browser keeps collapsed', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  const long = 'Push the boulder up the hill, all the way to the top, and then once more. '.repeat(2).trim();
  await createIssue(page, 'BLDR', long, 'To do');
  await createIssue(page, 'BLDR', 'Look up', 'In progress');
  await createIssue(page, 'BLDR', 'Find the hill', 'Done');
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();

  const { keyboard } = page;
  const group = (name: string) => page.getByRole('button', { name, exact: true });
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(
    [/^In progress/, /^To do/, 'Done Show 1 issue', 'Canceled Show 1 issue'],
  );
  await expect(page.getByRole('list', { name: 'To do' }).getByRole('listitem')).toContainText(['BLDR-1']);
  await expectAccessible(page);
  // The page never scrolls sideways at the narrowest supported width, however long a title is.
  await page.setViewportSize({ width: 960, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);

  await group('In progress').focus();
  await keyboard.press('Enter');
  await group('Done Show 1 issue').focus();
  await keyboard.press('Space');
  await expect(page.getByText('Look up')).toBeHidden();
  await page.reload();
  await expect(page.getByText('Find the hill')).toBeVisible();
  await expect(group('In progress Show 1 issue')).toBeVisible();
});

test('loads the rest of a long group as its end comes into view', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 51; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const rows = page.getByRole('list', { name: 'Backlog' }).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await page.getByRole('list', { name: 'Backlog' }).evaluate((list) => {
    const scroller = list.closest('section')?.parentElement;
    scroller?.scrollTo(0, scroller.scrollHeight);
  });
  await expect(rows).toHaveCount(51);
  await expect(rows.last()).toContainText('Push 1');
  expect(await page.evaluate(() => document.querySelectorAll('[data-more]').length)).toBe(0);
  await expectAccessible(page);
});

test('moves between the issues with the keyboard, and keeps the focused one in view', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 30; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
  await createIssue(page, 'BLDR', 'Look up', 'In progress');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Look up')).toBeVisible();

  const { keyboard } = page;
  const focused = page.locator(':focus');
  const expectInView = async (top: number) => {
    const box = await focused.boundingBox();
    expect(box?.y).toBeGreaterThanOrEqual(top);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(640);
  };
  for (const key of ['j', ...Array<string>(30).fill('ArrowDown')]) {
    await keyboard.press(key);
    await expectInView(0);
  }
  await expect(focused).toContainText('Push 1');
  await expect(focused).toHaveCSS('outline-style', 'solid');
  await expectAccessible(page);

  // Neither a menu nor a window lets the keys through to the list behind it.
  await page.getByRole('button', { name: /^AL, account menu/ }).click();
  await expect(page.getByRole('menu')).toBeVisible();
  for (const key of ['j', 'ArrowDown', 'k']) await keyboard.press(key);
  await expect(page.getByRole('menu').locator(':focus')).toHaveCount(1);
  await keyboard.press('Escape');
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await page.getByRole('option', { name: 'New project' }).click();
  const cancel = page.getByRole('button', { name: 'Cancel' });
  await cancel.focus();
  for (const key of ['j', 'ArrowDown', 'k']) await keyboard.press(key);
  await expect(cancel).toBeFocused();
  await cancel.click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  // The strip never covers the focused row.
  await page.route('**/graphql', (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await page.getByText('Push 1', { exact: true }).click();
  for (let count = 1; count <= 30; count += 1) {
    await keyboard.press('k');
    await expectInView(58);
  }
  await expect(focused).toContainText('Look up');
});

test('keeps the list while the server is away, and loads it again by itself', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createProject(page, 'Homelab', 'LAB');
  await createIssue(page, 'BLDR', 'Push 1');
  await createIssue(page, 'LAB', 'Buy a rack');
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Push 1')).toBeVisible();

  await page.route('**/graphql', (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await expect(page.getByText('Push 1')).toBeVisible();
  await expect(page.getByText(/^Next try in \d+ seconds?\.$/)).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await page.getByRole('option', { name: /^Homelab/ }).click();
  await expect(page.getByRole('heading', { name: 'This page isn’t loaded yet' })).toBeVisible();
  await expectAccessible(page);

  await page.unroute('**/graphql');
  await expect(page.getByText('Buy a rack')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toBeHidden();
});
