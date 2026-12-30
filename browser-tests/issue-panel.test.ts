import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

test('opens issues next to the list with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 40; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
  await createIssue(page, 'BLDR', 'Up the hill, all the way to the top. '.repeat(5).trim(), 'In progress');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Push 40')).toBeVisible();

  const { keyboard } = page;
  const focused = page.locator(':focus');
  const panel = page.getByRole('region', { name: /^Issue/ });
  const scrolled = () => page.evaluate(() => window.scrollY);
  for (let count = 1; count <= 31; count += 1) await keyboard.press('j');
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  const before = await scrolled();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-11');
  await expect(panel.getByRole('heading', { name: 'Push 11' })).toBeInViewport({ ratio: 1 });
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  expect(await scrolled()).toBe(before);
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);

  await keyboard.press('j');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-10');
  await page.goBack();
  await expect(panel.getByRole('heading', { name: 'Push 11' })).toBeVisible();
  await keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  await page.goBack();
  await expect(panel).toBeVisible();

  // The strip never covers the panel, also far down the page. It ends at 58.
  await page.route('**/graphql', (route) => route.abort());
  for (const key of ['j', 'Enter']) await keyboard.press(key);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  expect((await panel.boundingBox())?.y).toBeGreaterThan(58);
  await keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.unroute('**/graphql');
  // An address opens the same, also through sign-in, after a reload and next to the board.
  await page.context().clearCookies();
  await page.goto('/projects/bldr/issue/bldr-41');
  await signIn(page);
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-41');
  await page.reload();
  await expect(panel.getByRole('heading', { name: /^Up the hill/ })).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Details' })).toBeInViewport();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Board' }).click();
  await expect(page.getByRole('region', { name: 'Board' })).toBeVisible();
  await expectAccessible(page);
});
