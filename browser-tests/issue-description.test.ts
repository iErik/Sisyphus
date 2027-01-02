import { expect, type Locator, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, GRACE, createAccount, inviteGrace, menuButton, signIn } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

const panel = (page: Page, id = 'BLDR-1') => page.getByRole('region', { name: `Issue ${id}` });
const dialog = (page: Page, id = 'BLDR-1') => page.getByRole('dialog', { name: `Issue ${id}` });
const editorIn = (scope: Locator) => scope.getByRole('textbox', { name: 'Description' });

async function openEditor(scope: Locator, text?: string): Promise<Locator> {
  if (text) await scope.getByText(text).hover();
  await scope.getByRole('button', { name: 'Edit description' }).click();
  const editor = editorIn(scope);
  await expect(editor).toBeVisible();
  return editor;
}

async function replaceText(page: Page, editor: Locator, text: string): Promise<void> {
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type(text);
}

async function pasteText(editor: Locator, text: string): Promise<void> {
  await editor.evaluate((element, pasted) => {
    const data = new DataTransfer();
    data.setData('text/plain', pasted);
    element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  }, text);
}

async function signOut(page: Page): Promise<void> {
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/sign-in');
}

test('edits a description in the panel with typing and pasting, without loading images or the editor early', async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  let hasEditor = false;
  page.on('request', (request) => {
    hasEditor ||= request.url().includes('/assets/MilkdownDescription-');
    if (!request.url().startsWith(`${String(baseURL)}/`)) elsewhere.push(request.url());
  });
  page.on('dialog', () => elsewhere.push('a script'));
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(
    page,
    'BLDR',
    'Push',
    'In progress',
    'Start **here**.\n\n![A hill](https://example.com/a.png)',
  );
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  await expect(opened.getByText('Start here.')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(hasEditor).toBe(false);

  // Clicking the description itself starts nothing; only the control does.
  await opened.getByText('Start here.').click();
  await expect(opened.getByRole('group', { name: 'Edit description' })).toHaveCount(0);
  const edit = opened.getByRole('button', { name: 'Edit description' });
  await opened.getByText('Start here.').hover();
  await expect(edit).toHaveCSS('opacity', '1');
  await edit.click();
  const editor = editorIn(opened);
  await expect(editor).toBeVisible();
  expect(hasEditor).toBe(true);
  await expect(editor.locator('img[src]')).toHaveCount(0);

  await replaceText(page, editor, '- Typed item');
  await expect(editor.locator('ul li')).toHaveText('Typed item');
  await editor.click();
  await page.keyboard.press('ControlOrMeta+a');
  await pasteText(editor, '**Pasted bold**');
  await expect(editor.locator('strong')).toHaveText('Pasted bold');
  await expect(editor.locator('img[src]')).toHaveCount(0);
  await expectAccessible(page);

  await opened.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(opened.getByText('Pasted bold')).toBeVisible();
  await expect(opened.getByRole('button', { name: 'Edit description' })).toBeFocused();
  await expectReadable(page);
  await page.waitForLoadState('networkidle');
  expect(elsewhere).toEqual([]);
});

test('edits in the large window, keeps Escape from closing it while changed, and saves with Ctrl+Enter', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Old **description**.');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  await expect(opened.getByRole('heading', { name: 'Push' })).toBeVisible();
  const editor = await openEditor(opened, 'Old description.');
  await replaceText(page, editor, 'New **text**');
  await page.keyboard.press('Escape');
  await expect(opened).toBeVisible();
  await expect(editor).toBeVisible();
  await opened.getByRole('button', { name: 'Close issue' }).focus();
  await page.keyboard.press('Escape');
  await expect(opened).toBeVisible();
  await expect(editor).toBeVisible();
  await editor.focus();
  await page.keyboard.press('Control+Enter');
  await expect(editor).toBeHidden();
  await expect(opened).toBeVisible();
  await expect(opened.getByText('New text')).toBeVisible();
  await expect(opened.getByRole('button', { name: 'Edit description' })).toBeFocused();
  await expectAccessible(page);
});

test('keeps the hidden edit control out of the prose so links at the right stay clickable', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(
    page,
    'BLDR',
    'Push',
    'In progress',
    'Push the boulder up the long hill every day without stopping until you reach the very top and then read [the end of the line](https://example.com/end).',
  );
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  const edit = opened.getByRole('button', { name: 'Edit description' });
  await expect(edit).toHaveCSS('pointer-events', 'none');
  await expect(edit).toHaveCSS('opacity', '0');
  const link = opened.getByRole('link', { name: 'the end of the line' });
  await expect(link).toBeVisible();
  const [editBox, linkBox] = await Promise.all([edit.boundingBox(), link.boundingBox()]);
  expect(editBox).not.toBeNull();
  expect(linkBox).not.toBeNull();
  if (!editBox || !linkBox) throw new Error('Missing boxes');
  expect(editBox.y + editBox.height).toBeLessThanOrEqual(linkBox.y);
  const hitLink = () => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('a')?.textContent ?? null, {
    x: linkBox.x + linkBox.width / 2,
    y: linkBox.y + linkBox.height / 2,
  });
  expect(await hitLink()).toContain('the end of the line');
  await link.hover();
  await expect(edit).toHaveCSS('opacity', '1');
  expect(await hitLink()).toContain('the end of the line');
});

test('closes the editor on Escape while it is loading without closing the large window', async ({ page }) => {
  const held = Promise.withResolvers<undefined>();
  const finished = Promise.withResolvers<undefined>();
  await page.route(/\/assets\/MilkdownDescription-.*\.js$/, async (route) => {
    await held.promise;
    await route.continue();
    finished.resolve(undefined);
  });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Description.');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  await expect(opened.getByText('Description.')).toBeVisible();
  await opened.getByText('Description.').hover();
  await opened.getByRole('button', { name: 'Edit description' }).click();
  await expect(opened.getByText('Loading the editor…')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opened.getByRole('group', { name: 'Edit description' })).toHaveCount(0);
  await expect(opened).toBeVisible();
  await expect(opened.getByRole('button', { name: 'Edit description' })).toBeFocused();
  held.resolve(undefined);
  await finished.promise;
  await page.unroute(/\/assets\/MilkdownDescription-.*\.js$/);
});

test('shows the retry strip inside the large window when saving is unreachable, and saves once it is back', async ({ page }) => {
  let offline = false;
  let failed = false;
  await page.route('**/graphql', (route) => {
    const body = route.request().postData() ?? '';
    if (offline) return route.abort('connectionrefused');
    if (!failed && body.includes('ChangeIssueDescription')) {
      failed = true;
      offline = true;
      return route.abort('connectionrefused');
    }
    return route.continue();
  });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Description.');
  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = dialog(page);
  const editor = await openEditor(opened, 'Description.');
  await replaceText(page, editor, 'Offline edit');
  await opened.getByRole('button', { name: 'Save' }).click();

  const retry = opened.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible();
  await expect(opened.getByRole('alert').first()).toBeVisible();
  await expect(opened.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true');
  await expect(editor).toContainText('Offline edit');

  offline = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
  await expect(opened.getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'false');
  await opened.getByRole('button', { name: 'Save' }).click();
  await expect(editor).toBeHidden();
  await expect(opened.getByText('Offline edit')).toBeVisible();
});

test('keeps unsaved text across issues and clears it after a reload', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'First', 'In progress', 'First description.');
  await createIssue(page, 'BLDR', 'Second', 'To do', 'Second description.');
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.locator('#BLDR-1').click();
  const first = panel(page, 'BLDR-1');
  await expect(first.getByText('First description.')).toBeVisible();
  const editor = await openEditor(first, 'First description.');
  await replaceText(page, editor, 'Kept draft');

  await page.locator('#BLDR-2').click();
  const second = panel(page, 'BLDR-2');
  await expect(second.getByRole('heading', { name: 'Second' })).toBeVisible();
  await expect(editorIn(second)).toHaveCount(0);
  await page.locator('#BLDR-1').click();
  await expect(panel(page, 'BLDR-1').getByRole('heading', { name: 'First' })).toBeVisible();
  await expect(editorIn(panel(page, 'BLDR-1'))).toContainText('Kept draft');

  await page.reload();
  await expect(panel(page, 'BLDR-1').getByText('First description.')).toBeVisible();
  await expect(panel(page, 'BLDR-1').getByRole('group', { name: 'Edit description' })).toHaveCount(0);
  await expect(page.getByText('Kept draft')).toHaveCount(0);
});

test('clears unsaved text on sign-out so the next person does not see it', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Server description.');
  await inviteGrace(page);
  await page.goto('/sign-in');
  await signIn(page, ADA);
  await expect(menuButton(page, ADA)).toBeVisible();
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  await expect(opened.getByText('Server description.')).toBeVisible();
  const editor = await openEditor(opened, 'Server description.');
  await replaceText(page, editor, 'Unsaved secret');

  await signOut(page);
  await signIn(page, GRACE);
  await expect(menuButton(page, GRACE)).toBeVisible();
  await page.goto('/projects/BLDR/issue/BLDR-1');
  await expect(panel(page).getByText('Server description.')).toBeVisible();
  await expect(panel(page).getByRole('group', { name: 'Edit description' })).toHaveCount(0);
  await expect(page.getByText('Unsaved secret')).toHaveCount(0);
});

test('says when the editor could not load and loads it on retry', async ({ page }) => {
  let failed = false;
  await page.route(/\/assets\/MilkdownDescription-.*\.js$/, (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.abort('connectionrefused');
  });
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', 'Description.');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const opened = panel(page);
  await expect(opened.getByText('Description.')).toBeVisible();
  await opened.getByText('Description.').hover();
  await opened.getByRole('button', { name: 'Edit description' }).click();
  await expect(opened.getByRole('alert')).toContainText('The editor couldn’t be loaded.');
  await expect(editorIn(opened)).toHaveCount(0);
  await opened.getByRole('button', { name: 'Try again' }).click();
  await expect(editorIn(opened)).toBeVisible();
  await expect(opened.getByRole('alert')).toHaveCount(0);
});
