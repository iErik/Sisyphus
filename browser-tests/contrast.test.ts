import { expect } from '@playwright/test';
import { ADA, createAccount, createInvite, createResetLink, fillInSetup, GRACE, inviteGrace, signIn } from './accounts.ts';
import { expectReadable } from './contrast.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

test('keeps text readable before someone is in the app', async ({ page }) => {
  await fillInSetup(page);
  await expectReadable(page);
  await page.getByLabel('Email').fill('ada');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
  await expectReadable(page);

  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Sisyphus is ready' })).toBeVisible();
  await expectReadable(page);

  await page.context().clearCookies();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByRole('textbox', { name: 'Password' }).fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectReadable(page);
});

test('keeps text readable in the settings, on the members page and in its windows', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push the boulder');
  await createInvite(page, 'Contractor');
  await createResetLink(page, ADA.email);

  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Change email' })).toBeVisible();
  await expectReadable(page);
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByText('because this project already has issues')).toBeVisible();
  await expectReadable(page);

  await page.goto('/members');
  await expect(page.getByText('Contractor')).toBeVisible();
  await expect(page.getByText('Reset link expires')).toBeVisible();
  await page.getByRole('button', { name: /^Revoke Contractor/ }).hover();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Invite people' }).click();
  await expect(page.getByRole('dialog', { name: 'Invite someone' })).toBeVisible();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  await page.getByRole('button', { name: 'Copied' }).hover();
  await expectReadable(page);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: /^Revoke Contractor/ }).click();
  await expect(page.getByRole('button', { name: 'Revoke invite' })).toBeVisible();
  await expectReadable(page);

  await inviteGrace(page);
  await page.goto('/sign-in?return=/projects/BLDR/settings');
  await signIn(page, GRACE);
  await expect(page.getByText('Only admins can change project settings.')).toBeVisible();
  await expectReadable(page);
});
