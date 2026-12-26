import type { Page } from '@playwright/test';

export const ADA = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'push the boulder up',
};

export const GRACE = {
  name: 'Grace Hopper',
  email: 'grace@example.com',
  password: 'let the boulder roll',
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

/** Adds a second account, as the admin who is signed in. Afterwards, nobody is. */
export async function inviteGrace(page: Page): Promise<void> {
  const post = async (path: string, data: object) => {
    const answer = await page.request.post(path, {
      data,
      headers: { origin: new URL(page.url()).origin },
    });
    return (await answer.json()) as { data: { createInvite: { link: string } } };
  };
  const { data } = await post('/graphql', { query: 'mutation { createInvite(role: MEMBER) { link } }' });
  const token = new URL(data.createInvite.link).hash.slice(1);
  await post('/auth/invite/accept', { token, ...GRACE });
  await page.context().clearCookies();
}

/** Fills in the sign-in page and sends it. */
export async function signIn(
  page: Page,
  { email = ADA.email, password = ADA.password } = {},
): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
