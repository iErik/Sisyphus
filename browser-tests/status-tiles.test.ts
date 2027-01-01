import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject, createStatus } from './projects.ts';

const boxOf = async (element: Locator) => {
  const box = await element.boundingBox();
  if (!box) throw new Error('Not on the page');
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
};
/** Which sides of something fade out. */
const fadedIn = (element: Locator) =>
  element.locator('..').locator('[data-faded]').evaluateAll((edges) => edges.map((edge) => edge.getAttribute('data-faded')));
/** An outline of 2 pixels, 2 pixels away, has to fit between the faded edges. */
async function expectClear(element: Locator, scroller: Locator) {
  const width = (await scroller.getAttribute('aria-label')) === 'Board' ? 40 : 56;
  // The edges change a moment after something scrolled.
  await expect(async () => {
    const [box, around, faded] = await Promise.all([boxOf(element), boxOf(scroller), fadedIn(scroller)]);
    expect(box.x - 4).toBeGreaterThanOrEqual(around.x + (faded.includes('left') ? width : 0));
    expect(box.right + 4).toBeLessThanOrEqual(around.right - (faded.includes('right') ? width : 0));
    expect(box.y - 4).toBeGreaterThanOrEqual(around.y);
  }).toPass({ timeout: 3000 });
}
const pageSize = (page: Page) =>
  page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);

test('leads from the tiles to groups far down, with eleven statuses in a narrow window', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (const name of ['Testing', 'Ready to release', 'Blocked', 'Waiting for feedback', 'On hold']) {
    await createStatus(page, 'BLDR', name);
  }
  for (let number = 1; number <= 20; number += 1) await createIssue(page, 'BLDR', `Wait ${String(number)}`, 'Backlog');
  for (let number = 1; number <= 20; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`, 'In progress');
  await createIssue(page, 'BLDR', 'Release', 'Ready to release');
  await createIssue(page, 'BLDR', 'Find the hill', 'Done');
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const { keyboard } = page;
  const board = page.getByRole('region', { name: 'Board' });
  const tiles = page.getByRole('list', { name: 'Statuses' });
  const tile = (name: string) => tiles.getByRole('button', { name, exact: true });
  const group = (name: string) => page.getByRole('heading', { name, exact: true }).getByRole('button');
  const focused = page.locator(':focus');

  // The board fades only where there's more, and never over the focused card.
  await expect(board.getByText('Push 20')).toBeVisible();
  await expect.poll(() => fadedIn(board)).toEqual(['right']);
  await keyboard.press('j');
  for (const title of ['Push 20', 'Release', 'Find the hill', 'Go around']) {
    await keyboard.press('ArrowRight');
    await expect(focused).toContainText(title);
    await expectClear(focused, board);
  }
  await expect.poll(() => fadedIn(board)).toEqual(['left']);
  await expectAccessible(page);
  for (let count = 1; count <= 3; count += 1) await keyboard.press('ArrowLeft');
  await expect.poll(() => fadedIn(board)).toEqual(['left', 'right']);
  await expectClear(focused, board);

  // Tab brings a card back that's partly below a faded edge.
  await board.evaluate((element) => {
    element.scrollLeft = 576;
  });
  await keyboard.press('Shift+Tab');
  await keyboard.press('Tab');
  await expect(focused).toContainText('Push 20');
  await expectClear(focused, board);

  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect.poll(() => fadedIn(tiles)).toEqual(['right']);
  expect(await pageSize(page)).toEqual([960, 640]);
  await expect(tiles.getByRole('button')).toHaveText(['Backlog 20', 'In progress 20', 'Ready to release 1', 'Done 1', 'Canceled 1']);
  await expectAccessible(page);

  // A tile that's partly below the faded edge can be clicked, and doesn't move away under the mouse.
  const half = await boxOf(tile('Ready to release 1'));
  expect([half.x < 900, half.right > 936]).toEqual([true, true]);
  await page.mouse.click(900, half.y + 20);
  await expect(group('Ready to release')).toBeFocused();

  // With the mouse, far down.
  const before = await boxOf(tiles);
  await tile('Backlog 20').click();
  await expect(group('Backlog')).toBeFocused();
  await expect(group('Backlog')).toHaveCSS('outline-style', 'none');
  const list = await boxOf(group('Backlog').locator('xpath=ancestor::section/..'));
  // The heading is below the border and its own space of 6 pixels.
  expect((await boxOf(group('Backlog'))).y - list.y).toBe(7);
  expect(await boxOf(tiles)).toEqual(before);

  // The heading stays while its issues scroll below it, and the focused one is never behind it.
  await keyboard.press('ArrowDown');
  for (let count = 1; count < 20; count += 1) await keyboard.press('ArrowDown');
  await expect(focused).toContainText('Wait 1');
  for (let count = 1; count < 20; count += 1) {
    await keyboard.press('ArrowUp');
    const heading = await boxOf(group('Backlog'));
    expect(heading.y - list.y).toBeGreaterThanOrEqual(7);
    expect((await boxOf(focused)).y).toBeGreaterThanOrEqual(heading.bottom);
  }
  await expect(focused).toContainText('Wait 20');

  // A heading that the next group has pushed halfway out comes back with its whole outline.
  await group('Ready to release').focus();
  await group('In progress').evaluate((heading) => {
    const section = heading.closest('section');
    section?.parentElement?.scrollTo(0, section.offsetHeight - 20);
  });
  expect((await boxOf(group('In progress'))).y).toBeLessThan(list.y);
  await keyboard.press('Shift+Tab');
  await expect(group('In progress')).toBeFocused();
  expect((await boxOf(focused)).y - 2).toBeGreaterThanOrEqual(list.y + 1);
  await tile('Backlog 20').click();
  await keyboard.press('ArrowDown');

  // Collapsing a group far into it keeps its heading.
  await keyboard.press('ArrowUp');
  await expect(focused).toContainText('Release');
  await keyboard.press('ArrowUp');
  await expect(focused).toContainText('Push 1');
  await group('In progress').click();
  const collapsed = group('In progress Show 20 issues');
  await expect(collapsed).toBeFocused();
  expect((await boxOf(collapsed)).y - list.y).toBeGreaterThanOrEqual(7);
  await expect(collapsed).toBeInViewport({ ratio: 1 });
  await page.getByRole('list', { name: 'Ready to release' }).getByText('Release').waitFor();

  // With the keyboard alone. Tab scrolls the row, but never leaves a tile below a faded edge.
  await page.getByRole('button', { name: 'Board', exact: true }).focus();
  for (const name of ['Backlog 20', 'In progress 20', 'Ready to release 1', 'Done 1', 'Canceled 1']) {
    await keyboard.press('Tab');
    await expect(tile(name)).toBeFocused();
    await expectClear(tile(name), tiles);
  }
  await expect(tile('Canceled 1')).toHaveCSS('outline-style', 'solid');
  await expect.poll(() => fadedIn(tiles)).toEqual(['left']);
  await expectAccessible(page);
  await keyboard.press('Enter');
  await expect(group('Canceled')).toBeFocused();
  await expect(group('Canceled')).toHaveCSS('outline-style', 'solid');
  await expect(page.getByText('Go around')).toBeInViewport({ ratio: 1 });
  await page.reload();
  await expect(page.getByText('Go around')).toBeVisible();

  // An open issue takes its share of the width, and nothing makes the page longer.
  await page.getByText('Go around').click();
  await expect(page.getByRole('region', { name: 'Issue BLDR-43' })).toBeVisible();
  await expect.poll(() => fadedIn(tiles)).toEqual(['right']);
  expect(await pageSize(page)).toEqual([960, 640]);
  // In a very low window, the list keeps a useful height and the page scrolls instead.
  await page.setViewportSize({ width: 960, height: 360 });
  expect((await boxOf(group('Canceled').locator('xpath=ancestor::section/..'))).height).toBe(320);
});

test('keeps faded edges inside the focus outline of an empty board', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const board = page.getByRole('region', { name: 'Board' });
  const left = page.locator('[data-faded="left"]');
  const right = page.locator('[data-faded="right"]');
  await expect(right).toBeVisible();
  await page.getByRole('button', { name: 'Board', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(board).toBeFocused();
  await expect(right).toBeVisible();

  const boardBox = await boxOf(board);
  const expectInside = async (edge: Locator, side: 'left' | 'right') => {
    const box = await boxOf(edge);
    expect(box.y - boardBox.y).toBeGreaterThanOrEqual(2);
    expect(boardBox.bottom - box.bottom).toBeGreaterThanOrEqual(2);
    if (side === 'left') expect(box.x - boardBox.x).toBeGreaterThanOrEqual(2);
    else expect(boardBox.right - box.right).toBeGreaterThanOrEqual(2);
  };
  await expectInside(right, 'right');

  // Arrow keys scroll the empty board and update the faded edges inside the outline.
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => fadedIn(board)).toEqual(['left', 'right']);
  await expectInside(left, 'left');
  await expectInside(right, 'right');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => fadedIn(board)).toEqual(['right']);
});

test('keeps a failed load’s Try again and its outline clear of the sticky heading', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 51; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`, 'In progress');
  for (let number = 1; number <= 15; number += 1) await createIssue(page, 'BLDR', `Wait ${String(number)}`, 'Backlog');
  await page.route('**/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (!query.includes('MoreIssues')) return route.continue();
    await route.fulfill({
      json: { errors: [{ message: 'Something went wrong.', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] },
    });
  });
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();

  const tiles = page.getByRole('list', { name: 'Statuses' });
  const heading = page.getByRole('heading', { name: 'In progress', exact: true });
  const backlog = page.getByRole('heading', { name: 'Backlog', exact: true }).getByRole('button');
  const retry = page.getByRole('button', { name: 'Try again loading more issues in In progress' });

  // Scroll to the end of In progress so its failed load shows Try again there.
  await heading.locator('xpath=ancestor::section').evaluate((section) => {
    const element = section as HTMLElement;
    const scroller = element.parentElement;
    if (scroller) scroller.scrollTop = element.offsetTop + element.offsetHeight - scroller.clientHeight;
  });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Something went wrong.');

  // Jump to Backlog so the retry button is scrolled out of view above.
  await tiles.getByRole('button', { name: 'Backlog 15', exact: true }).click();
  await expect(backlog).toBeFocused();
  const list = await boxOf(backlog.locator('xpath=ancestor::section/..'));
  expect((await boxOf(retry)).bottom).toBeLessThanOrEqual(list.y);

  // Shift+Tab brings Try again back with its whole 4px outer outline below the sticky heading.
  await page.keyboard.press('Shift+Tab');
  await expect(retry).toBeFocused();
  const [buttonBox, headingBox] = await Promise.all([boxOf(retry), boxOf(heading)]);
  expect(buttonBox.y - 4).toBeGreaterThanOrEqual(headingBox.bottom);
});
