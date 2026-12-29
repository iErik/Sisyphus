import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createProject } from './projects.ts';

test('lists the projects, which open with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await expect(page.getByText('There are no projects yet')).toBeVisible();
  await createProject(page, 'Homelab', 'LAB');
  await createProject(page, 'Boulder', 'BLDR');
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveText(['Boulder', 'Homelab']);
  await expectAccessible(page);

  for (const key of ['Tab', 'Tab', 'Tab', 'Enter']) await page.keyboard.press(key);
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(page.getByText('No issues yet')).toBeVisible();
  await expectAccessible(page);
  await page.goBack();
  await expect(page.getByRole('listitem')).toHaveCount(2);
});

test('opens the address of a project after signing in, and after a reload', async ({ page, context }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await context.clearCookies();
  await page.goto('/projects/bldr');
  await signIn(page);
  await expect(page).toHaveURL('/projects/BLDR');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Boulder' })).toBeVisible();
});
