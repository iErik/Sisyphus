import { expect, type Locator } from '@playwright/test';
import { ADA, createAccount, menuButton } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

/** What someone can point at and use, by its role. */
const USABLE = ['a[href]', 'button', 'input', 'select', 'textarea', 'label:has(input)', '[role^=menuitem]', '[role=option]'];

/** The cursors over everything in here that can be used and seen. */
const cursors = async (part: Locator) => {
  const usable = part.locator(`:is(${USABLE.join(',')}):not(:disabled, [aria-disabled=true], [readonly])`).filter({ visible: true });
  await expect(usable.first()).toBeVisible();
  return usable.evaluateAll((all) => [...new Set(all.map((element) => getComputedStyle(element).cursor))]);
};

test('shows the pointer over everything that can be used', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push the boulder');
  const body = page.locator('body');

  await page.goto('/projects/BLDR');
  await expect(page.getByText('Push the boulder')).toBeVisible();
  expect(await cursors(body)).toEqual(['pointer']);
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await expect(page.getByRole('option', { name: /^Boulder/ })).toBeVisible();
  expect(await cursors(body)).toEqual(['pointer']);

  await page.goto('/projects/BLDR/settings');
  await expect(page.getByRole('radio').first()).toBeAttached();
  await expect(page.getByRole('textbox').first()).toBeVisible();
  expect(await cursors(body)).toEqual(['pointer']);
  // Its issue locks the prefix, and there's nothing to save yet.
  await expect(page.getByLabel('Issue prefix')).not.toHaveCSS('cursor', 'pointer');
  await expect(page.getByRole('button', { name: 'Save changes' })).not.toHaveCSS('cursor', 'pointer');

  await page.goto('/members');
  await page.getByRole('button', { name: /^Actions/ }).first().click();
  expect(await cursors(page.getByRole('menu'))).toEqual(['pointer']);
  await page.keyboard.press('Escape');
  await menuButton(page, ADA).click();
  expect(await cursors(page.getByRole('menu'))).toEqual(['pointer']);
});

test('shows the normal cursor over a button that is busy', async ({ page }) => {
  await createAccount(page);
  await page.context().clearCookies();
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(ADA.email);
  await page.getByLabel('Password', { exact: true }).fill(ADA.password);
  const button = page.locator('button[type=submit]');
  await expect(button).toHaveCSS('cursor', 'pointer');
  // The answer never comes, so the button stays busy.
  await page.route('**/auth/sign-in', () => undefined);
  await button.click();
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await expect(button).not.toHaveCSS('cursor', 'pointer');
});
