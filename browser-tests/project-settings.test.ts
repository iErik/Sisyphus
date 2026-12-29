import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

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
  await expect(page.getByLabel('Issue prefix')).not.toBeEditable();
  await expect(page.getByText('because this project already has issues')).toBeVisible();
  await expectAccessible(page);
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('shows members the settings of a project, read-only', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await inviteGrace(page);
  await page.goto('/projects/bldr/settings');
  await signIn(page, GRACE);
  await expect(page).toHaveURL('/projects/BLDR/settings');
  await expect(page.getByText('Only admins can change project settings.')).toBeVisible();
  await expect(page.getByLabel('Name')).not.toBeEditable();
  await expectAccessible(page);
});
