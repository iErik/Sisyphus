import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';

test('shows everyone to admins and members, opened with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await inviteGrace(page);

  for (const you of [ADA, GRACE]) {
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await signIn(page, you);
    await expect(page.getByText(/^Connected to Sisyphus/)).toBeVisible();
    for (const key of ['Tab', 'Tab', 'Enter']) await page.keyboard.press(key);
    await expect(page.locator(':focus')).toHaveText('Members');
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL('/members');
    const label = (person: typeof ADA) => person.name + (person === you ? ' (you)' : '') + person.email;
    await expect(page.getByRole('listitem')).toHaveText([`AL${label(ADA)}Admin`, `GH${label(GRACE)}Member`]);
    await expectAccessible(page);
  }
});
