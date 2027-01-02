import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject, interceptMoreIssues, internalServerError } from './projects.ts';

const seed = async (page: Page, issues: number) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= issues; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
};

test('loads more issues as a board column scrolls, at 960 pixels', async ({ page }) => {
  await seed(page, 51);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const column = page.getByRole('region', { name: /^Backlog/ }), cards = column.getByRole('listitem');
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
    await route.fulfill({ json: internalServerError });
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
  const arrival = Promise.withResolvers<undefined>();
  await interceptMoreIssues(page, async (_, route) => { await arrival.promise; await route.continue(); });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const rows = page.getByRole('list', { name: 'Backlog' }).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  const reading = rows.nth(49).getByRole('link');
  await reading.scrollIntoViewIfNeeded();
  const y = async () => Math.round((await reading.boundingBox())?.y ?? -1), before = await y();
  arrival.resolve(undefined);
  await expect(rows).toHaveCount(60);
  await expect.poll(y).toBe(before);
  await expectAccessible(page);
});

test('keeps what someone is reading in place when a refresh adds issues above, without browser anchoring', async ({ page }) => {
  await seed(page, 60);
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const list = page.getByRole('list', { name: 'Backlog' });
  const rows = list.getByRole('listitem');
  const scroller = list.locator('xpath=ancestor::section/..');
  // WebKit and Tauri can't be relied on for scroll anchoring, so prove the app's own path.
  expect(await scroller.evaluate((element) => getComputedStyle(element).overflowAnchor)).toBe('none');
  await expect(rows).toHaveCount(50);
  await scroller.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  await expect(rows).toHaveCount(60);
  await scroller.evaluate((element) => { element.scrollTop = 400; });
  const anchor = await scroller.evaluate((element) => {
    const top = element.getBoundingClientRect().top;
    const row = [...element.querySelectorAll<HTMLElement>('[data-row]')].find((item) => {
      const box = item.getBoundingClientRect();
      return box.top >= top && box.bottom <= element.getBoundingClientRect().bottom;
    });
    return row ? { id: row.id, y: row.getBoundingClientRect().top } : undefined;
  });
  if (!anchor) throw new Error('No visible issue');
  const y = async () => Math.round((await page.locator(`#${anchor.id}`).boundingBox())?.y ?? -1);
  await createIssue(page, 'BLDR', 'Newest');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Newest', { exact: true })).toBeAttached();
  await expect.poll(y).toBe(Math.round(anchor.y));

  await page.getByRole('button', { name: 'Board', exact: true }).click();
  const column = page.getByRole('region', { name: /^Backlog/ });
  const cards = column.getByRole('listitem');
  const columnScroller = column.getByRole('group');
  expect(await columnScroller.evaluate((element) => getComputedStyle(element).overflowAnchor)).toBe('none');
  await expect(cards).toHaveCount(60);
  await columnScroller.evaluate((element) => { element.scrollTop = 400; });
  const cardAnchor = await columnScroller.evaluate((element) => {
    const top = element.getBoundingClientRect().top;
    const card = [...element.querySelectorAll<HTMLElement>('[data-row]')].find((item) => {
      const box = item.getBoundingClientRect();
      return box.top >= top && box.bottom <= element.getBoundingClientRect().bottom;
    });
    return card ? { id: card.id, y: card.getBoundingClientRect().top } : undefined;
  });
  if (!cardAnchor) throw new Error('No visible card');
  const cardY = async () => Math.round((await page.locator(`#${cardAnchor.id}`).boundingBox())?.y ?? -1);
  await createIssue(page, 'BLDR', 'Newest again');
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByText('Newest again', { exact: true })).toBeAttached();
  await expect.poll(cardY).toBe(Math.round(cardAnchor.y));
  await expectAccessible(page);
});

test('loads more with J at the end of a list, then focuses the first new issue', async ({ page }) => {
  await seed(page, 51);
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const rows = page.getByRole('list', { name: 'Backlog' }).getByRole('listitem');
  await expect(rows).toHaveCount(50);
  const last = rows.nth(49).getByRole('link');
  await last.focus();
  await page.keyboard.press('j');
  await expect(rows).toHaveCount(51);
  await expect(page.locator(':focus')).toContainText('Push 1');
  await expectAccessible(page);
});

test('loads more with Down at the end of a board column, then focuses the first new issue', async ({ page }) => {
  await seed(page, 51);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const column = page.getByRole('region', { name: /^Backlog/ });
  const cards = column.getByRole('listitem');
  await expect(cards).toHaveCount(50);
  const last = cards.nth(49).getByRole('link');
  await last.focus();
  await page.keyboard.press('ArrowDown');
  await expect(cards).toHaveCount(51);
  await expect(page.locator(':focus')).toContainText('Push 1');
  await expectAccessible(page);
});

test('loads more with Next in the large window and moves to the first new issue', async ({ page }) => {
  await seed(page, 52);
  await page.goto('/projects/BLDR/issue/BLDR-3?expanded=true');
  const dialog = page.getByRole('dialog', { name: 'Issue BLDR-3' });
  const next = dialog.getByRole('button', { name: 'Next issue' });
  await expect(dialog.getByRole('heading', { name: 'Push 3' })).toBeVisible();
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-2?expanded=true');
  const moved = page.getByRole('dialog', { name: 'Issue BLDR-2' });
  await expect(moved.getByRole('heading', { name: 'Push 2' })).toBeVisible();
  await expect(moved.getByRole('button', { name: 'Next issue' })).toBeFocused();
  await expect(moved.getByRole('button', { name: 'Next issue' })).toBeEnabled();
  await expectAccessible(page);
});
