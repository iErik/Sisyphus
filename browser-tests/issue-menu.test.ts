import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

/** Pastes what the browser copied into a temporary field, inside an open dialog if there is one. */
async function pasted(page: Page): Promise<string> {
  await page.evaluate(() => {
    const field = Object.assign(document.createElement('input'), { id: 'paste-here' });
    (document.querySelector('dialog[open]') ?? document.body).append(field);
    field.focus();
  });
  await page.keyboard.press('ControlOrMeta+v');
  const text = await page.locator('#paste-here').inputValue();
  await page.evaluate(() => document.getElementById('paste-here')?.remove());
  return text;
}

/** Makes Boulder and its first issue from inside the page, for names Node doesn't resolve. */
async function addBoulderInPage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const post = async (query: string, variables: object) => {
      const response = await fetch('/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) });
      const answer = (await response.json()) as { errors?: unknown[] };
      if (!response.ok || answer.errors) throw new Error(JSON.stringify(answer));
    };
    await post('mutation ($name: String!, $prefix: String!) { createProject(name: $name, prefix: $prefix, color: GREEN) { id } }', { name: 'Boulder', prefix: 'BLDR' });
    await post('mutation ($project: String!, $title: String!) { createIssue(project: $project, title: $title) { id } }', { project: 'BLDR', title: 'Push the boulder' });
  });
}

test('opens the issue menu from the panel, rows and the large window, with the mouse and keyboard', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push the boulder', 'To do');
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
  await expect(panel.getByRole('heading', { name: 'Push the boulder' })).toBeVisible();
  const origin = new URL(page.url()).origin;

  const more = panel.getByRole('button', { name: 'Actions for BLDR-1' });
  await more.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(3);
  for (const text of ['Copy link', 'U', 'Copy ID', 'I', 'Copy branch name', 'B']) {
    await expect(menu.getByText(text, { exact: true })).toBeVisible();
  }
  await expectAccessible(page);
  await page.keyboard.press('Enter');
  await expect(page.getByText('Link copied')).toBeVisible();
  await expect(more).toBeFocused();
  expect(await pasted(page)).toBe(`${origin}/projects/BLDR/issue/BLDR-1`);

  await page.keyboard.press('i');
  await expect(page.getByText('ID copied')).toBeVisible();
  expect(await pasted(page)).toBe('BLDR-1');
  await page.keyboard.press('b');
  await expect(page.getByText('Branch name copied')).toBeVisible();
  expect(await pasted(page)).toBe('bldr-1-push-the-boulder');

  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.locator('#BLDR-1').click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('menuitem', { name: /Copy ID/ }).click();
  await expect(page.getByText('ID copied')).toBeVisible();

  await page.goto('/projects/BLDR/issue/BLDR-1?expanded=true');
  const dialog = page.getByRole('dialog', { name: 'Issue BLDR-1' });
  await expect(dialog.getByRole('heading', { name: 'Push the boulder' })).toBeVisible();
  await page.keyboard.press('.');
  await expect(page.getByRole('menu')).toBeVisible();
  await page.getByRole('menuitem', { name: /Copy link/ }).press('Enter');
  await expect(dialog.getByText('Link copied')).toBeVisible();
  expect(await pasted(page)).toBe(`${origin}/projects/BLDR/issue/BLDR-1`);
  await expect(dialog).toBeVisible();
});

for (const hostname of ['127.0.0.1', 'sisyphus.test']) {
  test.describe(`at http://${hostname}`, () => {
    test.use({ hostname });

    test('copies an issue’s link, including on plain HTTP, and says when it fails', async ({ page }) => {
      await createAccount(page);
      await addBoulderInPage(page);
      await page.goto('/projects/BLDR/issue/BLDR-1');
      await expect(page.getByRole('region', { name: 'Issue BLDR-1' }).getByRole('heading', { name: 'Push the boulder' })).toBeVisible();
      expect(await page.evaluate(() => isSecureContext)).toBe(hostname === '127.0.0.1');
      await page.keyboard.press('u');
      await expect(page.getByText('Link copied')).toBeVisible();
      expect(await pasted(page)).toBe(`${new URL(page.url()).origin}/projects/BLDR/issue/BLDR-1`);
      await expectAccessible(page);
      if (hostname === 'sisyphus.test') {
        await page.evaluate(() => {
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- Simulates the browser refusing to copy.
          document.execCommand = () => false;
        });
        await page.keyboard.press('i');
        await expect(page.getByRole('alert').filter({ hasText: 'Couldn’t copy the ID. Your browser didn’t allow it.' })).toBeVisible();
        await expectAccessible(page);
      }
    });
  });
}
