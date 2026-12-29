import { expect } from '@playwright/test';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';

test('opens the web UI, which reaches its server', async ({ page }) => {
  await createAccount(page);
  await expect(page.getByRole('link', { name: 'Sisyphus' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
});

test('opens the web UI at any address', async ({ page }) => {
  await createAccount(page);
  await page.goto('/nothing/here');
  await expect(page.getByRole('link', { name: 'Sisyphus' })).toBeVisible();
  await expect(page.getByText('Page not found')).toBeVisible();
});
