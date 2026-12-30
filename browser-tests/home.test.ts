import { expect } from '@playwright/test';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createProject } from './projects.ts';

test('opens the web UI, which reaches its server', async ({ page }) => {
  await createAccount(page);
  await expect(page.getByRole('link', { name: 'Sisyphus' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
});

test('gives the focus back when someone else creates the first project', async ({ page }) => {
  await createAccount(page);
  await page.getByRole('button', { name: 'Create your first project' }).click();
  await createProject(page, 'Boulder', 'BLDR');
  // As when someone comes back to the tab, which loads the list again. That does nothing while the list
  // is still loading, so it may take more than once.
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText('Boulder')).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 5000 });
  await expect(page.getByRole('dialog', { name: 'Create your first project' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'New project' })).toBeFocused();
});

test('opens the web UI at any address', async ({ page }) => {
  await createAccount(page);
  await page.goto('/nothing/here');
  await expect(page.getByRole('link', { name: 'Sisyphus' })).toBeVisible();
  await expect(page.getByText('Page not found')).toBeVisible();
});
