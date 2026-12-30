import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

async function archiveProject(page: Page, prefix: string) {
  await page.goto(`/projects/${prefix}/settings`);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
}

test('changes a project with the keyboard alone, until its first issue locks the prefix', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await page.getByRole('button', { name: 'Boulder, project menu' }).focus();
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Find a project');
  // Until the projects are there, the arrow keys lead elsewhere.
  await expect(page.getByRole('option', { name: /^Boulder/ })).toBeVisible();
  for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await keyboard.press(key);
  await expect(page).toHaveURL('/projects/BLDR/settings');
  await expect(page.getByRole('heading', { name: 'Project settings' })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel('Name').focus();
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('Rolling stone');
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Description (optional)');
  // It grows with its text up to ten lines, and then scrolls.
  const height = async () => (await focused.boundingBox())?.height;
  expect(await height()).toBe(84);
  await keyboard.type(['Up the hill', ...Array<string>(4).fill('and down')].join('\n'));
  expect(await height()).toBeGreaterThan(84);
  for (let line = 1; line <= 10; line += 1) await keyboard.press('Enter');
  expect(await height()).toBe(220);
  await expectAccessible(page);
  for (const key of ['Tab', 'ArrowRight', 'Tab']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName('Issue prefix');
  await keyboard.type('roll');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/ROLL/settings');
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(focused).toHaveAccessibleName('Issue prefix');
  await expect(page.getByRole('button', { name: 'Rolling stone, project menu' })).toBeVisible();

  await createIssue(page, 'ROLL', 'Push');
  await page.reload();
  await expect(page.getByLabel('Description (optional)')).toHaveValue(/^Up the hill\n(and down\n){3}and down$/);
  await expect(page.getByLabel('Issue prefix')).not.toBeEditable();
  await expect(page.getByText('because this project already has issues')).toBeVisible();
  await expectAccessible(page);
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('shows members the settings of a project, read-only', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR/settings');
  await page.getByLabel('Description (optional)').fill('Up the hill');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await inviteGrace(page);
  await page.goto('/projects/bldr/settings');
  await signIn(page, GRACE);
  await expect(page).toHaveURL('/projects/BLDR/settings');
  await expect(page.getByText('Only admins can change project settings.')).toBeVisible();
  for (const name of ['Name', 'Description']) await expect(page.getByLabel(name)).not.toBeEditable();
  await expect(page.getByLabel('Description')).toHaveValue('Up the hill');
  await expectAccessible(page);
});

test('archives and restores a project with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push');
  await page.goto('/projects/BLDR/settings');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const strip = page.getByText('You can read its issues, but not change them.');
  const archive = page.getByRole('button', { name: 'Archive project' });
  await archive.focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Archive Boulder?' })).toBeVisible();
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(focused).toHaveAccessibleName('Archive project');
  for (const key of ['Enter', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(strip).toBeFocused();
  await expect(archive).toBeHidden();
  await expect(page.getByLabel('Name')).not.toBeEditable();
  await expectAccessible(page);

  await page.goto('/projects/BLDR');
  await expect(page.getByText('Push')).toBeVisible();
  await expect(strip).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Restore' }).focus();
  await keyboard.press('Enter');
  await expect(strip).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Boulder' })).toBeFocused();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /^Boulder/ })).toBeVisible();
});

test('shows members an archived project without a way to restore it', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await archiveProject(page, 'BLDR');
  await inviteGrace(page);
  await page.goto('/projects/BLDR');
  await signIn(page, GRACE);
  await expect(page.getByText('This project is archived.')).toBeVisible();
  await expectAccessible(page);
  await expect(page.getByRole('button', { name: 'Restore' })).toBeHidden();
});

test('finds archived projects again with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  for (const [name, prefix] of [['Boulder', 'BLDR'], ['Kitchen', 'KIT']] as const) {
    await createProject(page, name, prefix);
    await archiveProject(page, prefix);
  }
  const { keyboard } = page;
  const focused = page.locator(':focus');

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Archived projects' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Restore Boulder' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeFocused();

  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'Boulder, project menu' }).focus();
  // The menu starts at the open project, and the archived ones are the last option.
  for (const key of ['Enter', 'ArrowUp', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName(/^Archived projects, back/);
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(focused).toHaveAccessibleName('Find a project');
  for (const key of ['ArrowUp', 'Enter', 'Tab', 'Tab']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName('Restore Kitchen');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Find a project');
  await expect(page.getByRole('option', { name: /^Kitchen/ })).toBeVisible();
  await expect(page).toHaveURL('/projects/BLDR');
});
