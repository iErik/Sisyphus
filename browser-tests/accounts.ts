import { expect, type Page } from '@playwright/test';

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
  await fillInAccount(page, ADA);
}

/** Fills in the fields of a new account, and stays in the last one. */
export async function fillInAccount(page: Page, { name, email, password }: typeof ADA): Promise<void> {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
}

/** Sets up a new installation, and ends in the app as its admin. */
export async function createAccount(page: Page): Promise<void> {
  await fillInSetup(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('heading', { name: 'Sisyphus is ready' }).waitFor();
}

/** The button that opens the avatar menu. It shows who is signed in. */
export const menuButton = (page: Page, { name }: typeof ADA) =>
  page.getByRole('button', { name: `account menu for ${name}` });

/** Sends what a page of the app would send, and returns the answer. */
export async function post(page: Page, path: string, data: object): Promise<unknown> {
  const answer = await page.evaluate(async ({ path, data }) => {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(data),
    });
    return { ok: response.ok, body: (await response.json()) as unknown };
  }, { path, data });
  expect(answer.ok).toBe(true);
  return answer.body;
}

/** Creates an invite for a member, as the admin who is signed in, and returns its link. */
export async function createInvite(page: Page, note?: string): Promise<string> {
  const query = 'mutation ($note: String) { createInvite(role: MEMBER, note: $note) { link } }';
  const answer = await post(page, '/graphql', { query, variables: { note } });
  return (answer as { data: { createInvite: { link: string } } }).data.createInvite.link;
}

/** Creates a reset link, as the admin who is signed in, and returns it. */
export async function createResetLink(page: Page, email: string): Promise<string> {
  const query = 'mutation ($email: String!) { createResetLink(email: $email) { link } }';
  const answer = await post(page, '/graphql', { query, variables: { email } });
  return (answer as { data: { createResetLink: { link: string } } }).data.createResetLink.link;
}

/** Adds a second account, as the admin who is signed in. Afterwards, nobody is. */
export async function inviteGrace(page: Page): Promise<void> {
  const token = new URL(await createInvite(page)).hash.slice(1);
  await post(page, '/auth/invite/accept', { token, ...GRACE });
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
