import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, signIn } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

const dialog = (page: Page, id: string) => page.getByRole('dialog', { name: `Issue ${id}` });
const panel = (page: Page) => page.getByRole('region', { name: /^Issue/ });
const column = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });

const boxOf = async (element: Locator) => {
  const box = await element.boundingBox();
  if (!box) throw new Error('Not in view');
  return { ...box, right: box.x + box.width, bottom: box.y + box.height };
};

test('opens the large window with the keyboard, steps through issues, and keeps its address', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'First issue', 'To do', 'About the **first** issue.');
  await createIssue(page, 'BLDR', 'Second issue', 'In progress', 'About the second issue.');
  await createIssue(page, 'BLDR', 'Third issue', 'To do', '## Steps\n\n- [x] Done\n- [ ] Open');
  await createIssue(page, 'BLDR', 'Done issue', 'Done');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Third issue')).toBeVisible();

  const { keyboard } = page;
  const row = page.getByRole('link', { name: /BLDR-3/ });
  await row.focus();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3');
  await expect(panel(page).getByRole('heading', { name: 'Third issue' })).toBeVisible();
  const expand = panel(page).getByRole('button', { name: 'Expand issue' });
  await expand.focus();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3?expanded=true');
  const opened = dialog(page, 'BLDR-3');
  await expect(opened.getByRole('heading', { name: 'Third issue' })).toBeVisible();
  await expect(opened.getByRole('heading', { name: 'Steps 1 of 2' })).toBeVisible();
  await expect(opened.locator('[role="status"][aria-live="polite"]')).toHaveText('Issue BLDR-3: Third issue');
  await expect(opened.getByRole('term')).toHaveText(['Status', 'Priority', 'Assignee']);
  await expect(opened.getByText('No assignee')).toBeVisible();
  await expect(page.locator('#BLDR-3')).toHaveAttribute('aria-current', 'page');
  expect(await page.locator('#BLDR-3').evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
  await expectAccessible(page);
  await expectReadable(page);
  await page.setViewportSize({ width: 960, height: 640 });
  await expectReadable(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);
  await page.setViewportSize({ width: 1440, height: 900 });

  // The list's order is Second, Third, First, and Done's issue is skipped.
  await opened.getByRole('button', { name: 'Previous issue' }).focus();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-2?expanded=true');
  const second = dialog(page, 'BLDR-2');
  await expect(second.getByRole('heading', { name: 'Second issue' })).toBeVisible();
  await expect(second.locator('[role="status"][aria-live="polite"]')).toHaveText('Issue BLDR-2: Second issue');
  await expect(second.getByRole('button', { name: 'Previous issue' })).toBeDisabled();
  const next = second.getByRole('button', { name: 'Next issue' });
  await next.focus();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3?expanded=true');
  await expect(dialog(page, 'BLDR-3').getByRole('heading', { name: 'Third issue' })).toBeVisible();
  await expect(dialog(page, 'BLDR-3').locator('[role="status"][aria-live="polite"]')).toHaveText('Issue BLDR-3: Third issue');
  // The focus stays on Next, so pressing Enter again reaches the last issue.
  await expect(page.getByRole('button', { name: 'Next issue' })).toBeFocused();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-1?expanded=true');
  const last = dialog(page, 'BLDR-1');
  await expect(last.getByRole('heading', { name: 'First issue' })).toBeVisible();
  await expect(last.locator('[role="status"][aria-live="polite"]')).toHaveText('Issue BLDR-1: First issue');
  await expect(last.getByRole('button', { name: 'Next issue' })).toBeDisabled();

  // Escape goes back to the panel first, and gives the focus to its expand button.
  await keyboard.press('Escape');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-1');
  await expect(dialog(page, 'BLDR-1')).toHaveCount(0);
  await expect(panel(page).getByRole('heading', { name: 'First issue' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Expand issue' })).toBeFocused();
  // Expanding and stepping added no history steps.
  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(panel(page)).toHaveCount(0);

  // A lowercase or wrong-project address survives reload and sign-in, in the large window.
  await page.context().clearCookies();
  await page.goto('/projects/lab/issue/bldr-3?expanded=true');
  await signIn(page);
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3?expanded=true');
  await expect(dialog(page, 'BLDR-3').getByRole('heading', { name: 'Third issue' })).toBeVisible();
  await page.reload();
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3?expanded=true');
  await expect(dialog(page, 'BLDR-3').getByRole('heading', { name: 'Third issue' })).toBeVisible();
  const close = dialog(page, 'BLDR-3').getByRole('button', { name: 'Close issue' });
  await close.focus();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(dialog(page, 'BLDR-3')).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: /BLDR-3/ })).toBeFocused();
});

test('opens the panel from the board and slides the columns only when it would cover the card', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Backlog issue', 'Backlog');
  await createIssue(page, 'BLDR', 'To do issue', 'To do');
  await createIssue(page, 'BLDR', 'In progress issue', 'In progress');
  await createIssue(page, 'BLDR', 'In review issue', 'In review');
  await createIssue(page, 'BLDR', 'Done issue', 'Done');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  const board = page.getByRole('region', { name: 'Board' });
  await expect(board.getByText('Backlog issue')).toBeVisible();
  const scrollLeft = () => board.evaluate((element) => element.scrollLeft);

  // A card in the first column stays visible, so the board doesn't move.
  const first = page.locator('#BLDR-1');
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-1');
  await expect(panel(page)).toHaveCount(1);
  expect(await scrollLeft()).toBe(0);

  // Put a card in the last column just inside the board, then open it with the keyboard.
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(panel(page)).toHaveCount(0);
  await board.evaluate((element, id) => {
    const card = document.getElementById(id);
    if (!card) throw new Error('No card');
    const around = element.getBoundingClientRect();
    const box = card.getBoundingClientRect();
    element.scrollLeft += box.right - (around.right - 16);
  }, 'BLDR-5');
  const last = page.locator('#BLDR-5');
  const before = await scrollLeft();
  expect(before).toBeGreaterThan(0);
  await last.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-5');
  const openedPanel = panel(page);
  await expect(openedPanel.getByRole('heading', { name: 'Done issue' })).toBeVisible();
  await expect.poll(scrollLeft).toBeGreaterThan(before);
  await expect(page.locator('[data-faded="right"]')).toBeVisible();
  await expect
    .poll(async () => {
      const [card, around, side] = await Promise.all([boxOf(last), boxOf(board), boxOf(openedPanel)]);
      return card.x >= around.x + 44 && card.right <= around.right - 44 && card.right <= side.x;
    })
    .toBe(true);
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);

  // Closing returns the focus to the card.
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(panel(page)).toHaveCount(0);
  await expect(last).toBeFocused();
});

test('keeps an open card in view when it loads later and when the window narrows', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 51; number += 1) await createIssue(page, 'BLDR', `Done ${String(number)}`, 'Done');
  await page.setViewportSize({ width: 1440, height: 900 });
  // The oldest issue is below the first 50 of Done, so its card is not on the board at first.
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const board = page.getByRole('region', { name: 'Board' });
  const openedPanel = panel(page);
  await expect(openedPanel.getByRole('heading', { name: 'Done 1' })).toBeVisible();
  const card = page.locator('#BLDR-1');
  await expect(card).toHaveCount(0);
  // Loading the rest of the column adds the open card without changing openId.
  await column(page, 'Done').getByRole('group').evaluate((group) => {
    group.scrollTo(0, group.scrollHeight);
  });
  await expect(card).toHaveCount(1);
  const expectInView = async () => {
    await expect
      .poll(async () => {
        const [box, around, side] = await Promise.all([boxOf(card), boxOf(board), boxOf(openedPanel)]);
        return box.x >= around.x + 44 && box.right <= around.right - 44 && box.right <= side.x;
      })
      .toBe(true);
  };
  await expectInView();
  // Narrowing the window changes the board's width while the panel stays open.
  const before = await board.evaluate((element) => element.scrollLeft);
  await page.setViewportSize({ width: 960, height: 640 });
  await expectInView();
  expect(await board.evaluate((element) => element.scrollLeft)).toBeGreaterThan(before);
  // Expanding the issue keeps the card active under ?expanded=true.
  await openedPanel.getByRole('button', { name: 'Expand issue' }).click();
  await expect(dialog(page, 'BLDR-1')).toBeVisible();
  await expect(card).toHaveAttribute('aria-current', 'page');
  expect(await card.evaluate((element) => getComputedStyle(element).boxShadow)).not.toBe('none');
});
