import { expect } from '@playwright/test';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';

test('opens the web UI, which reaches its server', async ({ page }) => {
  await createAccount(page);
  await expect(page.getByRole('link', { name: 'Sisyphus' })).toBeVisible();
  await expect(page.getByText(/^Connected to Sisyphus \d/)).toBeVisible();
});
