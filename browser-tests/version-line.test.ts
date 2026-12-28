import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, type Page } from '@playwright/test';
import backend from '../packages/backend/package.json' with { type: 'json' };
import { expectAccessible } from './accessibility.ts';
import { ADA, createAccount, createInvite, createResetLink, menuButton } from './accounts.ts';
import { test as base } from './installation.ts';

/** The link leads to a website of the test's own, which keeps the `Referer` of every visit. */
const test = base.extend<{ visits: (string | undefined)[] }>({
  // eslint-disable-next-line no-empty-pattern
  visits: async ({}, use) => use([]),
  sourceUrl: async ({ visits }, use) => {
    const website = createServer(({ url, headers }, response) => {
      if (url === '/fork') visits.push(headers.referer);
      response.end('The source code');
    }).listen(0, '127.0.0.1');
    await once(website, 'listening');
    await use(`http://127.0.0.1:${(website.address() as AddressInfo).port.toString()}/fork`);
    website.closeAllConnections();
    website.close();
  },
});

const NAME = `Sisyphus ${backend.version} · Source code (opens in a new tab)`;

/** Opens the link in some way, checks what the other website can see of our page, and closes it. */
async function expectPrivateTab(page: Page, sourceUrl: string, open: () => Promise<void>) {
  const [tab] = await Promise.all([page.context().waitForEvent('page'), open()]);
  await expect(tab.getByText('The source code')).toBeVisible();
  expect(tab.url()).toBe(sourceUrl);
  expect(await tab.evaluate(() => [window.opener as unknown, document.referrer])).toEqual([null, '']);
  await tab.close();
}

test('opens the source code from the avatar menu with the keyboard alone', async ({ page, sourceUrl, visits }) => {
  await createAccount(page);
  await page.goto('/somewhere?view=board');
  await menuButton(page, ADA).focus();
  const { keyboard } = page;
  const line = page.getByRole('menuitem', { name: NAME });
  for (const key of ['Enter', 'Space']) {
    await keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeFocused();
    for (const name of ['Members', 'Sign out']) {
      await keyboard.press('ArrowDown');
      await expect(page.getByRole('menuitem', { name })).toBeFocused();
    }
    await keyboard.press('ArrowDown');
    await expect(line).toBeFocused();
    await expectAccessible(page);
    await expectPrivateTab(page, sourceUrl, () => keyboard.press(key));
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(menuButton(page, ADA)).toBeFocused();
  }
  await expect(page).toHaveURL('/somewhere?view=board');
  expect(visits).toEqual([undefined, undefined]);
});

test('can be opened while signing out, which goes on', async ({ page, sourceUrl }) => {
  await createAccount(page);
  const answer = Promise.withResolvers<undefined>();
  await page.route('**/auth/sign-out', async (route) => {
    await answer.promise;
    await route.continue();
  });
  await menuButton(page, ADA).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('menuitem', { name: 'Signing out…' })).toBeVisible();
  await expectPrivateTab(page, sourceUrl, () => page.getByRole('menuitem', { name: NAME }).click());
  answer.resolve(undefined);
  await expect(page).toHaveURL('/sign-in');
});

test('is under the card of every page for people who are signed out', async ({ page, sourceUrl, visits }) => {
  const line = page.getByRole('link', { name: NAME });
  const expectLine = async (path: string) => {
    // A new page, because only the part after the "#" may be different.
    await page.goto('about:blank');
    await page.goto(path);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(line).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const card = await page.getByRole('main').boundingBox();
      const box = await line.boundingBox();
      expect(box?.y).toBeGreaterThan((card?.y ?? Infinity) + (card?.height ?? 0));
      await expectAccessible(page);
    }
    // What someone typed and the address, which can hold a secret token, are still there afterwards.
    const password = page.getByRole('textbox', { name: /password/i });
    await password.fill('push the boulder');
    const address = page.url();
    await expectPrivateTab(page, sourceUrl, () => line.click());
    await expect(password).toHaveValue('push the boulder');
    expect(page.url()).toBe(address);
  };
  await expectLine('/setup');
  await createAccount(page);
  const links = [await createInvite(page), await createResetLink(page, ADA.email)];
  await page.context().clearCookies();
  for (const path of ['/sign-in', ...links]) await expectLine(path);
  expect(visits).toEqual([undefined, undefined, undefined, undefined]);
});

test('never keeps a page waiting', async ({ page }) => {
  await createAccount(page);
  await page.context().clearCookies();
  await page.route('**/graphql', () => undefined);
  await page.goto('/sign-in');
  await expect(page.getByLabel('Email')).toBeFocused();
  await expect(page.getByRole('link', { name: NAME })).toBeHidden();
});
