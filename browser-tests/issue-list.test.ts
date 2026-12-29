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

test('loads the rest of a long group, and moves the focus there', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 51; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
  await page.goto('/projects/BLDR');
  const rows = page.getByRole('list', { name: 'Backlog' }).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await page.getByRole('button', { name: 'Show more issues in Backlog' }).press('Enter');
  await expect(rows).toHaveCount(51);
  await expect(page.locator(':focus')).toContainText('BLDR-1Push 1');
  await expectAccessible(page);
});
