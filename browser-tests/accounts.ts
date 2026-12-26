import type { Page } from '@playwright/test';

export const ADA = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'push the boulder up',
};

/** Opens a new installation and fills in the setup page, without sending it. */
export async function fillInSetup(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByLabel('Name').fill(ADA.name);
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(ADA.password);
}

/** Sets up a new installation, and ends in the app as its admin. */
export async function createAccount(page: Page): Promise<void> {
  await fillInSetup(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('/');
}

/** Fills in the sign-in page and sends it. */
export async function signIn(page: Page, { password = ADA.password } = {}): Promise<void> {
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
