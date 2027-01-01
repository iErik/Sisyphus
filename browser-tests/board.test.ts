import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

const column = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
const heightOf = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);

test('shows six columns of the same width, which scroll on their own', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 12; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`, 'To do');
  await createIssue(page, 'BLDR', 'W'.repeat(80), 'In progress');
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  await page.goto('/projects/BLDR');
  const board = page.getByRole('region', { name: 'Board' });
  const canceled = column(page, 'Canceled');

  for (const width of [960, 1920]) {
    await page.setViewportSize({ width, height: 700 });
    for (const name of ['Backlog', 'To do', 'In progress', 'Canceled']) {
      expect((await column(page, name).boundingBox())?.width).toBe(269);
    }
    // Only the board and its columns scroll, never the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect(await heightOf(page)).toBe(0);
    await expectAccessible(page);
  }

  await page.setViewportSize({ width: 960, height: 700 });
  await expect(canceled).not.toBeInViewport();
  await board.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect(canceled).toBeInViewport({ ratio: 1 });

  const heading = column(page, 'To do').getByRole('heading');
  await board.evaluate((element) => {
    element.scrollLeft = 0;
  });
  const before = await heading.boundingBox();
  await expect(page.getByText('Push 1', { exact: true })).not.toBeInViewport();
  await column(page, 'To do').getByRole('group').focus();
  await page.keyboard.press('End');
  await expect(page.getByText('Push 1', { exact: true })).toBeInViewport({ ratio: 1 });
  expect(await heading.boundingBox()).toEqual(before);
});

test('switches between the board and the list with the keyboard, and remembers it', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR');
  await expect(page.getByRole('heading', { name: 'No issues yet' })).toBeInViewport();
  await expect(page.getByRole('heading', { name: 'Backlog 0' })).toBeVisible();
  await expectAccessible(page);
  await createIssue(page, 'BLDR', 'Push');
  await page.reload();
  await expect(page.getByText('Push')).toBeVisible();
  const list = page.getByRole('button', { name: 'List', exact: true });
  await list.focus();
  await page.keyboard.press('Enter');
  await expect(list).toBeFocused();
  await expect(page.getByRole('region', { name: 'Board' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('list', { name: 'Statuses' })).toBeVisible();
  await expect(page).toHaveURL('/projects/BLDR');
});

test('shows long names and high counts in full when someone points at them', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'To do');
  // Nobody can rename a status yet, and a thousand issues would take a while.
  const long = 'Waiting until somebody has reviewed it';
  await page.route('**/graphql', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('"In progress"', `"${long}"`).replace('"issueCount":1', '"issueCount":1234');
    await route.fulfill({ response, body });
  });
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const tooltip = page.getByRole('tooltip');
  // In many small movements, as a hand does. After a single one, Radix still waits to see where it goes.
  const pointAt = async (element: Locator) => {
    const box = await element.boundingBox();
    await page.mouse.move((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2, { steps: 20 });
  };

  const todo = page.getByRole('heading', { name: 'To do 1,234' });
  await expect(todo).toContainText('999+');
  await pointAt(todo);
  await expect(tooltip).toHaveText('To do: 1,234 issues');
  await pointAt(page.getByRole('heading', { name: `${long} 0` }));
  await expect(tooltip).toHaveText(`${long}: 0 issues`);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveCount(0);
  await pointAt(page.getByRole('heading', { name: 'Backlog 0' }));
  // Longer than a tooltip takes to open.
  await page.waitForTimeout(700);
  await expect(tooltip).toHaveCount(0);

  await page.getByRole('button', { name: 'List', exact: true }).click();
  await pointAt(page.getByRole('list', { name: 'Statuses' }).getByText(long));
  await expect(tooltip).toHaveText(`${long}: 0 issues`);
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);
});

test('moves through the whole board with the keyboard, and never cuts off the focused card', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  // One in three is a few lines high. "In progress" and "In review" stay empty.
  const title = (number: number) => `Push ${String(number)}${number % 3 === 0 ? ' up the whole hill'.repeat(5) : ''}`;
  for (const name of ['Backlog', 'To do', 'Done']) {
    for (let number = 1; number <= 12; number += 1) await createIssue(page, 'BLDR', title(number), name);
  }
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const { keyboard } = page;
  const board = page.getByRole('region', { name: 'Board' });
  const focused = page.locator(':focus');
  /** The focused card and its outline of 2 pixels, 2 pixels away, have to fit in all that scrolls. */
  const expectWhole = async () => {
    const cutOff = await focused.evaluate((card) => {
      const { top, bottom, left, right } = card.getBoundingClientRect();
      const around = [card.closest('[role="group"]'), card.closest('[role="region"]'), document.documentElement];
      return around.filter((element) => {
        const box = element?.getBoundingClientRect();
        return !box || top - 4 < box.top || bottom + 4 > box.bottom || left - 4 < box.left || right + 4 > box.right;
      }).length;
    });
    expect(cutOff).toBe(0);
  };
  const press = async (key: string) => {
    await keyboard.press(key);
    await expectWhole();
  };
  await expect(board.getByText('BLDR-12', { exact: true })).toBeVisible();
  await expectAccessible(page);

  for (const key of Array<string>(12).fill('j')) await press(key);
  await expect(focused).toContainText('BLDR-1 Push 1');
  await expect(focused).toHaveCSS('outline-style', 'solid');
  await press('ArrowRight');
  await expect(column(page, 'To do').locator(':focus')).toHaveCount(1);
  for (const key of Array<string>(12).fill('ArrowUp')) await press(key);
  await expect(focused).toContainText('BLDR-24');
  await press('ArrowRight');
  await expect(column(page, 'Done').locator(':focus')).toContainText('BLDR-36');
  await press('ArrowRight');
  await expect(focused).toContainText('Go around');
  await press('ArrowRight');
  await expect(focused).toContainText('Go around');
  await expectAccessible(page);
  for (const key of Array<string>(3).fill('ArrowLeft')) await press(key);
  await expect(column(page, 'Backlog').locator(':focus')).toHaveCount(1);

  // Tab leaves the board at once, and comes back to the same card.
  const last = await focused.textContent();
  await keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Board', exact: true })).toBeFocused();
  await keyboard.press('Tab');
  await expect(focused).toHaveText(last ?? '');

  // Closing an issue leads to its card, also one far down.
  await page.goto('/projects/BLDR/issue/BLDR-25');
  await expect(column(page, 'Done').getByText('BLDR-25')).toBeAttached();
  await keyboard.press('Escape');
  await expect(focused).toContainText('BLDR-25');
  await expectWhole();
});

test('keeps an opened card clear of the faded edge at 960 pixels', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (const name of ['Backlog', 'To do', 'In progress', 'In review', 'Done', 'Canceled']) await createIssue(page, 'BLDR', `${name} issue`, name);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const board = page.getByRole('region', { name: 'Board' });
  const card = page.locator('#BLDR-5');
  // Put Done's card just inside the board's right edge, with Canceled beyond so that edge fades.
  await board.evaluate((element, id) => {
    const [around, box] = [element.getBoundingClientRect(), document.getElementById(id)?.getBoundingClientRect()];
    if (box) element.scrollLeft += box.right - (around.right - 16);
  }, 'BLDR-5');
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-5');
  await expect(page.getByRole('region', { name: 'Issue BLDR-5' })).toBeVisible();
  await expect(page.locator('[data-faded="right"]')).toBeVisible();
  await expect.poll(async () => {
    const [box, around] = await Promise.all([card.boundingBox(), board.boundingBox()]);
    return (box?.x ?? 0) + (box?.width ?? 0) + 4 <= (around?.x ?? 0) + (around?.width ?? 0) - 40;
  }).toBe(true);
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);
});

test('keeps the board while the server is away, and loads it again by itself', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createProject(page, 'Homelab', 'LAB');
  await createIssue(page, 'BLDR', 'Push 1');
  await createIssue(page, 'BLDR', 'Push 2');
  await createIssue(page, 'LAB', 'Buy a rack');
  await page.goto('/projects/BLDR');
  await expect(page.getByText('Push 1')).toBeVisible();

  await page.route('**/graphql', (route) => route.abort());
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  for (const key of ['j', 'j']) await page.keyboard.press(key);
  await expect(page.locator(':focus')).toContainText('Push 1');
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await page.getByRole('option', { name: /^Homelab/ }).click();
  await expect(page.getByRole('heading', { name: 'This page isn’t loaded yet' })).toBeVisible();
  await page.unroute('**/graphql');
  await expect(page.getByText('Buy a rack')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole('alert')).toBeHidden();
});
