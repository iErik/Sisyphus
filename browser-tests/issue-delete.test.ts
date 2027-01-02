import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

test('deletes an issue from its confirmation, with the focus and history afterwards', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Roll it down', 'To do');
  await createIssue(page, 'BLDR', 'Reach the top', 'To do');
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const panel = page.getByRole('region', { name: 'Issue BLDR-2' });
  const dialog = page.getByRole('dialog', { name: 'Delete BLDR-2?' });

  await page.getByRole('link', { name: /BLDR-2/ }).click();
  await expect(panel.getByRole('heading', { name: 'Reach the top' })).toBeVisible();
  await keyboard.press('Backspace');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('“Reach the top” is gone for good. Its ID is never used again. To keep its history, change its status to Canceled instead.');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expectAccessible(page);

  // Enter activates the focused Cancel, so it does not delete the issue.
  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: /BLDR-2/ })).toBeVisible();
  await expect(focused).toHaveAccessibleName(/BLDR-2/);

  await keyboard.press('Backspace');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Delete issue' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(panel).toBeHidden();
  await expect(page.getByRole('link', { name: /BLDR-2/ })).toHaveCount(0);
  await expect(page.getByText('BLDR-2 was deleted')).toBeVisible();
  await expect(focused).toHaveAccessibleName(/BLDR-1/);
  await expect(page.getByRole('button', { name: 'To do 1' })).toBeVisible();
  await expectAccessible(page);

  // Back goes to the view without the deleted issue.
  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(page.getByRole('region', { name: /^Issue/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Board' }).click();
  const board = page.getByRole('region', { name: 'Board' });
  await expect(board).toBeVisible();
  await expect(board.getByText('BLDR-2')).toHaveCount(0);
});

test('only lets its creator or an admin delete an issue', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Created by Ada', 'To do');
  await inviteGrace(page);
  await page.goto('/projects/BLDR/issue/BLDR-1');
  await signIn(page, GRACE);
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-1');
  const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
  await expect(panel.getByRole('heading', { name: 'Created by Ada' })).toBeVisible();
  await page.getByRole('button', { name: 'Actions for BLDR-1' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  await expect(menu.getByRole('menuitem', { name: /Delete issue/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.keyboard.press('Backspace');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await createIssue(page, 'BLDR', 'Created by Grace', 'To do');
  await page.goto('/projects/BLDR/issue/BLDR-2');
  await expect(page.getByRole('region', { name: 'Issue BLDR-2' }).getByRole('heading', { name: 'Created by Grace' })).toBeVisible();
  await page.getByRole('button', { name: 'Actions for BLDR-2' }).click();
  await expect(page.getByRole('menu').getByRole('menuitem', { name: /Delete issue/ })).toBeVisible();
});
