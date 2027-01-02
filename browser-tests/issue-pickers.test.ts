import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject, internalServerError } from './projects.ts';

const panel = (page: Page, id = 'BLDR-1') => page.getByRole('region', { name: `Issue ${id}` });
const dialog = (page: Page, id = 'BLDR-1') => page.getByRole('dialog', { name: `Issue ${id}` });
const statusTrigger = (scope: Locator, name: string) => scope.getByRole('button', { name: `Change status: ${name}` });
const overflow = (element: Element) => element.scrollWidth - element.clientWidth;

test('changes status with the keyboard, shows it before the answer, refuses and retries, and fits at 960', async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  let mode: 'hold' | 'refuse' | 'ok' = 'hold';
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('ChangeIssue(')) return route.continue();
    if (mode === 'hold') {
      await held.promise;
      mode = 'refuse';
      return route.fulfill({ json: { errors: [{ message: 'The project is archived.', extensions: { code: 'PROJECT_ARCHIVED' } }] } });
    }
    if (mode === 'refuse') return route.fulfill({ json: internalServerError });
    return route.continue();
  });

  await page.setViewportSize({ width: 1440, height: 900 });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const trigger = statusTrigger(opened, 'In progress');
  await expect(trigger).toBeVisible();

  await trigger.focus();
  await page.keyboard.press('Enter');
  const field = page.getByRole('combobox', { name: 'Change status' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Done');
  await page.keyboard.press('Enter');

  // The panel and the board show the new status before the server has answered.
  await expect(statusTrigger(opened, 'Done')).toBeVisible();
  await expect(page.getByRole('region', { name: /^Done/ }).getByRole('link', { name: /BLDR-1/ })).toBeVisible();

  await page.setViewportSize({ width: 960, height: 640 });
  expect(await page.locator('html').evaluate(overflow)).toBe(0);
  held.resolve(undefined);
  const notice = page.getByRole('alert').filter({ hasText: 'BLDR-1 is back in In progress' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('The project is archived.');
  await expect(statusTrigger(opened, 'In progress')).toBeVisible();
  await expect(notice).toBeInViewport();
  expect(await page.locator('html').evaluate(overflow)).toBe(0);
  await expectAccessible(page);
  await expectReadable(page);

  mode = 'ok';
  await notice.getByRole('button', { name: 'Try again' }).click();
  await expect(statusTrigger(opened, 'Done')).toBeVisible();
  await expect(notice).toBeHidden();
  await expect(statusTrigger(opened, 'Done')).toBeVisible();
});

test('uses all three pickers in the large window, and keeps a refused notice inside it', async ({ page }) => {
  let refuse = true;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (body.includes('ChangeIssue(') && refuse) {
      refuse = false;
      return route.fulfill({ json: internalServerError });
    }
    return route.continue();
  });

  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  await expect(opened.getByRole('heading', { name: 'Push' })).toBeVisible();

  await statusTrigger(opened, 'In progress').click();
  await expect(opened.getByRole('combobox', { name: 'Change status' })).toBeVisible();
  await opened.getByRole('option', { name: 'Done' }).click();
  const notice = opened.getByRole('alert').filter({ hasText: 'BLDR-1 is back in In progress' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Something went wrong.');
  await expect(statusTrigger(opened, 'In progress')).toBeVisible();
  await notice.getByRole('button', { name: 'Close' }).click();
  await expect(notice).toBeHidden();

  await statusTrigger(opened, 'In progress').click();
  await opened.getByRole('option', { name: 'Done' }).click();
  await expect(statusTrigger(opened, 'Done')).toBeVisible();

  await opened.getByRole('button', { name: /Change priority:/ }).click();
  await opened.getByRole('option', { name: 'High priority' }).click();
  await expect(opened.getByRole('button', { name: 'Change priority: High priority' })).toBeVisible();

  await expectAccessible(page);
  await opened.getByRole('button', { name: 'Change assignee: No assignee' }).click();
  await opened.getByRole('option', { name: /Ada/ }).click();
  await expect(opened.getByRole('button', { name: 'Change assignee: Ada' })).toBeVisible();
  await expectReadable(page);
});

test('disables the pickers while the server is away', async ({ page }) => {
  let offline = false;
  await page.route('**/graphql', (route) => (offline ? route.abort('connectionrefused') : route.continue()));
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  await expect(statusTrigger(opened, 'In progress')).toBeVisible();

  offline = true;
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  await expect(page.getByRole('alert')).toContainText('Can’t reach the server');
  await expect(statusTrigger(opened, 'In progress')).toBeDisabled();
  await expect(opened.getByRole('button', { name: /Change priority:/ })).toBeDisabled();
  await expect(opened.getByRole('button', { name: /Change assignee:/ })).toBeDisabled();
  await expectAccessible(page);

  offline = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(statusTrigger(opened, 'In progress')).toBeEnabled({ timeout: 15_000 });
});

const LONG_REASON =
  'The project is archived, so this change and every later change to its issues are refused until an admin restores it. Please ask an admin to restore the project and then try again.';

test('shows a long reason in full at 960 and restores focus after closing the notice', async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  let calls = 0;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('ChangeIssue(')) return route.continue();
    calls += 1;
    if (calls === 1) {
      await held.promise;
      return route.fulfill({ json: { errors: [{ message: LONG_REASON, extensions: { code: 'PROJECT_ARCHIVED' } }] } });
    }
    return route.continue();
  });

  await page.setViewportSize({ width: 960, height: 640 });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  const trigger = statusTrigger(opened, 'In progress');
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press('Enter');
  const field = page.getByRole('combobox', { name: 'Change status' });
  await expect(field).toBeFocused();
  await page.keyboard.type('Done');
  await page.keyboard.press('Enter');
  await expect(statusTrigger(opened, 'Done')).toBeFocused();
  held.resolve(undefined);

  const notice = opened.getByRole('alert');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(LONG_REASON);
  await expect(notice).toBeInViewport();
  const reason = notice.getByText(LONG_REASON);
  const metrics = await reason.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      height: element.getBoundingClientRect().height,
      textOverflow: style.textOverflow,
      whiteSpace: style.whiteSpace,
    };
  });
  expect(metrics.textOverflow).not.toBe('ellipsis');
  expect(metrics.whiteSpace).not.toBe('nowrap');
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(metrics.height).toBeGreaterThan(30);
  const titleStyle = await notice.locator('p').first().evaluate((element) => {
    const style = getComputedStyle(element);
    return { textOverflow: style.textOverflow, whiteSpace: style.whiteSpace };
  });
  expect(titleStyle.textOverflow).not.toBe('ellipsis');
  expect(titleStyle.whiteSpace).not.toBe('nowrap');
  expect(await page.locator('html').evaluate(overflow)).toBe(0);
  await expectAccessible(page);
  await expectReadable(page);

  await notice.getByRole('button', { name: 'Close' }).click();
  await expect(notice).toBeHidden();
  await expect(statusTrigger(opened, 'In progress')).toBeFocused();
});

test('restores focus after trying a failed change again', async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  let calls = 0;
  await page.route('**/graphql', async (route) => {
    const body = route.request().postData() ?? '';
    if (!body.includes('ChangeIssue(')) return route.continue();
    calls += 1;
    if (calls === 1) {
      await held.promise;
      return route.fulfill({ json: internalServerError });
    }
    return route.continue();
  });

  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  const trigger = statusTrigger(opened, 'In progress');
  await expect(trigger).toBeVisible();
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Done');
  await page.keyboard.press('Enter');
  await expect(statusTrigger(opened, 'Done')).toBeFocused();
  held.resolve(undefined);

  const notice = opened.getByRole('alert');
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Try again' }).click();
  await expect(notice).toBeHidden();
  await expect(statusTrigger(opened, 'Done')).toBeVisible();
  await expect(statusTrigger(opened, 'Done')).toBeFocused();
});
