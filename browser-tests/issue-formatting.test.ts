import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

const panel = (page: Page, id = 'BLDR-1') => page.getByRole('region', { name: `Issue ${id}` });
const dialog = (page: Page, id = 'BLDR-1') => page.getByRole('dialog', { name: `Issue ${id}` });
const editorIn = (scope: Locator) => scope.getByRole('textbox', { name: 'Description' });

async function openEditor(scope: Locator, text: string) {
  await scope.getByText(text).hover();
  await scope.getByRole('button', { name: 'Edit description' }).click();
  const editor = editorIn(scope);
  await expect(editor).toBeVisible();
  return editor;
}

async function selectAll(page: Page, editor: Locator) {
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
}

test('formats text with the bar, chooses a heading and adds and removes a link, fitting in the panel at 960', async ({ page }) => {
  const problems: string[] = [];
  page.on('pageerror', (error) => { problems.push(error.message); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Plain text');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const editor = await openEditor(opened, 'Plain text');
  const toolbar = opened.getByRole('toolbar', { name: 'Formatting' });
  await expect(toolbar).toBeVisible();
  expect(await toolbar.getByRole('button').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))).toEqual([
    'Heading', 'Bold', 'Italic', 'Strikethrough', 'Code', 'Link',
    'Bulleted list', 'Numbered list', 'Checklist', 'Quote', 'Code block',
  ]);
  await expectReadable(page);

  await selectAll(page, editor);
  await toolbar.getByRole('button', { name: 'Bold' }).click();
  await expect(editor.locator('strong')).toHaveText('Plain text');
  await expect(toolbar.getByRole('button', { name: 'Bold' })).toHaveAttribute('aria-pressed', 'true');
  await expect(toolbar.getByRole('button', { name: 'Italic' })).toHaveAttribute('aria-pressed', 'false');

  await selectAll(page, editor);
  await toolbar.getByRole('button', { name: 'Link' }).click();
  const address = page.getByLabel('Link address');
  await expect(address).toBeFocused();
  await address.fill('javascript:alert(1)');
  await page.getByRole('button', { name: 'Add link' }).click();
  await expect(page.getByText(/Use an http, https or mailto address/)).toBeVisible();
  await expect(editor.locator('a')).toHaveCount(0);
  await address.fill('https://example.com');
  await page.getByRole('button', { name: 'Add link' }).click();
  await expect(editor.locator('a[href^="https://example.com"]')).toHaveText('Plain text');
  await expect(toolbar.getByRole('button', { name: 'Link' })).toHaveAttribute('aria-pressed', 'true');

  await selectAll(page, editor);
  await toolbar.getByRole('button', { name: 'Link' }).click();
  await expect(address).toHaveValue('https://example.com/');
  await page.getByRole('button', { name: 'Remove link' }).click();
  await expect(editor.locator('a')).toHaveCount(0);

  await selectAll(page, editor);
  await toolbar.getByRole('button', { name: 'Heading' }).click();
  await page.getByRole('menuitemradio', { name: 'Heading 2' }).click();
  await expect(editor.locator('h2')).toHaveText('Plain text');
  await expect(toolbar.getByRole('button', { name: 'Heading' })).toHaveAttribute('aria-pressed', 'true');
  await editor.click();

  await page.setViewportSize({ width: 960, height: 640 });
  expect(await page.locator('html').evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  expect(await toolbar.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expectAccessible(page);

  await opened.getByRole('button', { name: 'Save' }).click();
  await expect(editorIn(opened)).toHaveCount(0);
  await expect(opened.getByText('Plain text')).toBeVisible();
  expect(problems).toEqual([]);
});

test('uses the formatting bar with the keyboard in the large window, and Escape closes only the link popover', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Big');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  const editor = await openEditor(opened, 'Big');
  const toolbar = opened.getByRole('toolbar', { name: 'Formatting' });

  await selectAll(page, editor);
  const bold = toolbar.getByRole('button', { name: 'Bold' });
  await bold.focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('strong')).toHaveText('Big');
  await expect(editor).toBeFocused();

  await selectAll(page, editor);
  const heading = toolbar.getByRole('button', { name: 'Heading' });
  await heading.focus();
  await page.keyboard.press('Enter');
  const headingTwo = opened.getByRole('menuitemradio', { name: 'Heading 2' });
  await expect(headingTwo).toBeVisible();
  await headingTwo.focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('h2 strong')).toHaveText('Big');

  await selectAll(page, editor);
  await toolbar.getByRole('button', { name: 'Link' }).click();
  await expect(opened.getByLabel('Link address')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opened.getByLabel('Link address')).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expect(opened).toBeVisible();

  await heading.focus();
  await page.keyboard.press('Enter');
  const headingThree = opened.getByRole('menuitemradio', { name: 'Heading 3' });
  await expect(headingThree).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(headingThree).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expectAccessible(page);
  await expectReadable(page);
});

test('scrolls a long code line inside the editor instead of widening the panel at 960', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', `Long code\n\n\`\`\`js\n${'const boulder = '.repeat(80)}\n\`\`\``);
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const editor = await openEditor(opened, 'Long code');
  const pre = editor.locator('pre');
  await expect(pre).toBeVisible();
  expect(await pre.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  const overflow = (locator: Locator) => locator.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(await overflow(opened.getByRole('group', { name: 'Details' }))).toBe(0);
  expect(await overflow(opened)).toBe(0);
  expect(await overflow(page.locator('html'))).toBe(0);
  await expectAccessible(page);
});

test('closes the link popover and heading menu on Escape without closing the editor in the panel', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Plain text');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const editor = await openEditor(opened, 'Plain text');
  const toolbar = opened.getByRole('toolbar', { name: 'Formatting' });
  await toolbar.getByRole('button', { name: 'Link' }).click();
  const address = page.getByLabel('Link address');
  await expect(address).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(address).toHaveCount(0);
  await expect(editor).toBeVisible();
  await toolbar.getByRole('button', { name: 'Heading' }).click();
  const headingTwo = page.getByRole('menuitemradio', { name: 'Heading 2' });
  await expect(headingTwo).toBeVisible();
  await headingTwo.focus();
  await page.keyboard.press('Escape');
  await expect(headingTwo).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expectAccessible(page);
});

test('moves through the formatting bar with arrow keys and keeps issue shortcuts out while it has focus', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Plain text');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const editor = await openEditor(opened, 'Plain text');
  const toolbar = opened.getByRole('toolbar', { name: 'Formatting' });
  const heading = toolbar.getByRole('button', { name: 'Heading' });
  const bold = toolbar.getByRole('button', { name: 'Bold' });
  const last = toolbar.getByRole('button', { name: 'Code block' });
  await heading.focus();
  await expect(heading).toHaveAttribute('tabindex', '0');
  await expect(bold).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('ArrowRight');
  await expect(bold).toBeFocused();
  await expect(bold).toHaveAttribute('tabindex', '0');
  await expect(heading).toHaveAttribute('tabindex', '-1');
  await page.keyboard.press('End');
  await expect(last).toBeFocused();
  await page.keyboard.press('Home');
  await expect(heading).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(last).toBeFocused();

  for (const key of ['j', 'k', 's', 'ArrowUp', 'ArrowDown', 'u', 'i', 'b', '.']) await page.keyboard.press(key);
  await expect(last).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByText('Link copied')).toHaveCount(0);
  await expect(editor).toBeVisible();
  await expectAccessible(page);
});
