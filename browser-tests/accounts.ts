import type { Page } from '@playwright/test';

export const ADA = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'push the boulder up',
};

/** Sets up a new installation, and ends in the app as its admin. */
export async function createAccount(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill(ADA.name);
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(ADA.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('/');
}
