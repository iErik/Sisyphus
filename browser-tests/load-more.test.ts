import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject, interceptMoreIssues } from './projects.ts';

const seed = async (page: Page, issues: number) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= issues; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
};

test('loads more issues as a board column scrolls, at 960 pixels', async ({ page }) => {
  await seed(page, 51);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');

  const column = page.getByRole('region', { name: /^Backlog/ });
  const cards = column.getByRole('listitem');
  await expect(cards).toHaveCount(50);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);
  await column.getByRole('group').evaluate((group) => { group.scrollTo(0, group.scrollHeight); });
  await expect(cards).toHaveCount(51);
  await expect(column.getByText('Push 1', { exact: true })).toBeVisible();
  const found = await page.evaluate(() => (window as unknown as { find: (text: string) => boolean }).find.call(window, 'Push 1'));
  expect(found).toBe(true);
  await expectAccessible(page);
});

test('shows loading and then a failure to try again without looping', async ({ page }) => {
  await seed(page, 51);
  const gate = Promise.withResolvers<undefined>();
  let moreRequests = 0;
  await interceptMoreIssues(page, async (count, route) => {
    moreRequests = count;
    if (count !== 1) return route.continue();
    await gate.promise;
    await route.fulfill({ json: { errors: [{ message: 'Something went wrong.', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] } });
  });

  await page.goto('/projects/BLDR');
  const column = page.getByRole('region', { name: /^Backlog/ });
  await column.getByRole('group').evaluate((group) => { group.scrollTo(0, group.scrollHeight); });
  await expect(column.getByRole('status')).toHaveText('Loading more issues in Backlog…');
  gate.resolve(undefined);
  const retry = page.getByRole('button', { name: 'Try again loading more issues in Backlog' });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Something went wrong.');
  expect(moreRequests).toBe(1);
  await page.waitForTimeout(700);
  expect(moreRequests).toBe(1);

  await retry.click();
  await expect(column.getByRole('listitem')).toHaveCount(51);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(moreRequests).toBe(2);
  await expectAccessible(page);
});

test('keeps what someone is reading in place while more issues load', async ({ page }) => {
  await seed(page, 60);
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const list = page.getByRole('list', { name: 'Backlog' });
  const rows = list.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await list.locator('xpath=ancestor::section/..').evaluate((element) => { element.scrollTop = element.scrollHeight - element.clientHeight - 90; });
  const anchor = await rows.evaluateAll((items) => {
    const row = items.find((item) => { const box = item.getBoundingClientRect(); return box.top >= 0 && box.bottom <= window.innerHeight; });
    const link = row?.querySelector('a');
    return link ? { id: link.id, y: link.getBoundingClientRect().top } : undefined;
  });
  if (!anchor) throw new Error('No visible issue');
  const y = async () => Math.round((await page.locator(`#${anchor.id}`).boundingBox())?.y ?? -1);
  await expect(rows).toHaveCount(60);
  await expect.poll(y).toBe(Math.round(anchor.y));
  await expectAccessible(page);
});
