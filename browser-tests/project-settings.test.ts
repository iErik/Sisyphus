import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

async function archiveProject(page: Page, prefix: string) {
  await page.goto(`/projects/${prefix}/settings`);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
}

test('changes a project with the keyboard alone, until its first issue locks the prefix', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await page.getByRole('button', { name: 'Boulder, project menu' }).focus();
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Find a project');
  // Until the projects are there, the arrow keys lead elsewhere.
  await expect(page.getByRole('option', { name: /^Boulder/ })).toBeVisible();
  for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await keyboard.press(key);
  await expect(page).toHaveURL('/projects/BLDR/settings');
  await expect(page.getByRole('heading', { name: 'Project settings' })).toBeVisible();
  await expectAccessible(page);

  await page.getByLabel('Name').focus();
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('Rolling stone');
  await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Description (optional)');
  // It grows with its text up to ten lines, and then scrolls.
  const height = async () => (await focused.boundingBox())?.height;
  expect(await height()).toBe(84);
  await keyboard.type(['Up the hill', ...Array<string>(4).fill('and down')].join('\n'));
  expect(await height()).toBeGreaterThan(84);
  for (let line = 1; line <= 10; line += 1) await keyboard.press('Enter');
  expect(await height()).toBe(220);
  await expectAccessible(page);
  for (const key of ['Tab', 'ArrowRight', 'Tab']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName('Issue prefix');
  await keyboard.type('roll');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/ROLL/settings');
  await expect(page.getByText('Saved')).toBeVisible();
  await expect(focused).toHaveAccessibleName('Issue prefix');
  await expect(page.getByRole('button', { name: 'Rolling stone, project menu' })).toBeVisible();

  await createIssue(page, 'ROLL', 'Push');
  await page.reload();
  await expect(page.getByLabel('Description (optional)')).toHaveValue(/^Up the hill\n(and down\n){3}and down$/);
  await expect(page.getByLabel('Issue prefix')).not.toBeEditable();
  await expect(page.getByText('because this project already has issues')).toBeVisible();
  await expectAccessible(page);
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('shows members the settings of a project, read-only', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR/settings');
  await page.getByLabel('Description (optional)').fill('Up the hill');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved')).toBeVisible();
  await inviteGrace(page);
  await page.goto('/projects/bldr/settings');
  await signIn(page, GRACE);
  await expect(page).toHaveURL('/projects/BLDR/settings');
  await expect(page.getByText('Only admins can change project settings.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Statuses' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add status' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Actions for/ })).toHaveCount(0);
  for (const name of ['Name', 'Description']) await expect(page.getByLabel(name)).not.toBeEditable();
  await expect(page.getByLabel('Description')).toHaveValue('Up the hill');
  await expectAccessible(page);
});

test('archives and restores a project with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push');
  await page.goto('/projects/BLDR/settings');
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const strip = page.getByText('You can read its issues, but not change them.');
  const archive = page.getByRole('button', { name: 'Archive project' });
  await archive.focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Archive Boulder?' })).toBeVisible();
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(focused).toHaveAccessibleName('Archive project');
  for (const key of ['Enter', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(strip).toBeFocused();
  await expect(archive).toBeHidden();
  await expect(page.getByLabel('Name')).not.toBeEditable();
  await expect(page.getByRole('button', { name: 'Add status' })).toHaveCount(0);
  await expectAccessible(page);

  await page.goto('/projects/BLDR');
  await expect(page.getByText('Push')).toBeVisible();
  await expect(strip).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Restore' }).focus();
  await keyboard.press('Enter');
  await expect(strip).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Boulder' })).toBeFocused();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /^Boulder/ })).toBeVisible();
});

test('shows members an archived project without a way to restore it', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await archiveProject(page, 'BLDR');
  await inviteGrace(page);
  await page.goto('/projects/BLDR');
  await signIn(page, GRACE);
  await expect(page.getByText('This project is archived.')).toBeVisible();
  await expectAccessible(page);
  await expect(page.getByRole('button', { name: 'Restore' })).toBeHidden();
});

test('finds archived projects again with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  for (const [name, prefix] of [['Boulder', 'BLDR'], ['Kitchen', 'KIT']] as const) {
    await createProject(page, name, prefix);
    await archiveProject(page, prefix);
  }
  const { keyboard } = page;
  const focused = page.locator(':focus');

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Archived projects' })).toBeVisible();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Restore Boulder' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeFocused();

  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'Boulder, project menu' }).focus();
  // The menu starts at the open project, and the archived ones are the last option.
  for (const key of ['Enter', 'ArrowUp', 'Enter']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName(/^Archived projects, back/);
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(focused).toHaveAccessibleName('Find a project');
  for (const key of ['ArrowUp', 'Enter', 'Tab', 'Tab']) await keyboard.press(key);
  await expect(focused).toHaveAccessibleName('Restore Kitchen');
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Find a project');
  await expect(page.getByRole('option', { name: /^Kitchen/ })).toBeVisible();
  await expect(page).toHaveURL('/projects/BLDR');
});

test('adds, changes and removes project links and shows them in the project menu', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR/settings');
  await expect(page.getByText('No links yet. Add a design file, a repository or any other page.')).toBeVisible();
  for (let i = 1; i <= 6; i += 1) {
    await page.getByRole('button', { name: 'Add link' }).click();
    await page.getByLabel('Address').fill(`example${i.toString()}.com/path`);
    if (i !== 2) await page.getByLabel('Name (optional)').fill(`Doc ${i.toString()}`);
    await page.getByRole('button', { name: 'Add link' }).last().click();
    await expect(page.getByRole('link', { name: i === 2 ? /example2\.com/ : new RegExp(`Doc ${i.toString()}`) })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add link' })).toBeFocused();
  }
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Actions for Doc 1' }).click();
  await page.getByRole('menuitem', { name: 'Change' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Actions for Doc 1' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Change' }).click();
  await page.getByLabel('Name (optional)').fill('Design file');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const designLink = page.getByRole('link', { name: /Design file/ });
  await expect(designLink).toHaveAttribute('href', 'https://example1.com/path');
  await expect(designLink).toHaveAttribute('target', '_blank');
  await expect(designLink).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.getByRole('button', { name: 'Actions for Design file' })).toBeFocused();
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await expect(page.getByRole('option', { name: /Design file/ })).toBeVisible();
  await expect(page.getByRole('option', { name: /Doc 6/ })).toBeHidden();
  await page.getByRole('option', { name: 'Show 1 more' }).click();
  const search = page.getByRole('combobox', { name: 'Find a project' });
  await expect(search).toBeFocused();
  await expect(page.getByRole('option', { name: /Doc 6/, selected: true })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('option', { name: /Project settings/, selected: true })).toBeVisible();
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Actions for Doc 6' }).click();
  await page.getByRole('menuitem', { name: 'Remove' }).click();
  await expect(page.getByRole('link', { name: /Doc 6/ })).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Links' })).toBeFocused();
});

test('adds, renames and recolors statuses with the keyboard alone, and shows them on the board', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR');
  const openSettings = async () => {
    await page.getByRole('button', { name: 'Boulder, project menu' }).click();
    await page.getByRole('option', { name: /^Project settings/ }).click();
    await expect(page).toHaveURL('/projects/BLDR/settings');
  };
  await page.evaluate(() => { document.body.dataset.kept = 'yes'; });
  await openSettings();
  const { keyboard } = page;
  const focused = page.locator(':focus');
  await expect(page.getByRole('heading', { name: 'Statuses' })).toBeVisible();
  await expectAccessible(page);

  // Add an active status, with the default yellow changed to orange from the palette.
  await page.getByRole('button', { name: 'Add status' }).nth(1).focus();
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Status name');
  await expect(page.getByRole('button', { name: 'Color: Yellow' })).toBeVisible();
  await keyboard.type('Testing');
  await keyboard.press('Shift+Tab');
  await expect(focused).toHaveAccessibleName('Color: Yellow');
  await keyboard.press('Enter');
  const palette = page.getByRole('radiogroup', { name: 'Color' });
  await expect(palette.getByRole('radio', { name: 'Yellow' })).toBeFocused();
  await expectAccessible(page);
  await keyboard.press('ArrowRight');
  await expect(palette.getByRole('radio', { name: 'Orange' })).toBeFocused();
  await expect(palette.getByRole('radio', { name: 'Orange' })).toHaveAttribute('aria-checked', 'true');
  await keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Color: Orange' })).toBeFocused();
  for (let i = 0; i < 3; i += 1) await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Save');
  await keyboard.press('Enter');
  const testingRow = page.getByRole('listitem').filter({ hasText: 'Testing' });
  await expect(testingRow).toBeVisible();
  await expect(testingRow).toContainText('0 issues');
  await expect(focused).toHaveAccessibleName('Add status');
  await page.route('**/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (query.includes('query ProjectIssues')) await route.abort();
    else await route.continue();
  });

  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR');
  expect(await page.evaluate(() => document.body.dataset.kept)).toBe('yes');
  const testingColumn = page.getByRole('heading', { name: /Testing/ });
  await expect(testingColumn).toBeVisible();
  await expect(testingColumn.locator('.bg-tile-status-orange')).toHaveCount(1);

  // Rename it from the menu, without saving a color change.
  await openSettings();
  await page.getByRole('button', { name: 'Actions for Testing' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Status name');
  await expect(focused).toHaveValue('Testing');
  await keyboard.press('ControlOrMeta+a');
  await keyboard.type('Tested');
  await keyboard.press('Enter');
  const testedRow = page.getByRole('listitem').filter({ hasText: 'Tested' });
  await expect(testedRow).toBeVisible();
  await expect(page.getByRole('button', { name: 'Actions for Tested' })).toBeFocused();

  // Change its color from the menu, starting in the open palette.
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Change color' })).toBeFocused();
  await keyboard.press('Enter');
  const paletteAgain = page.getByRole('radiogroup', { name: 'Color' });
  await expect(paletteAgain.getByRole('radio', { name: 'Orange' })).toBeFocused();
  await keyboard.press('ArrowRight');
  await expect(paletteAgain.getByRole('radio', { name: 'Pink' })).toBeFocused();
  await keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Color: Pink' })).toBeFocused();
  for (let i = 0; i < 3; i += 1) await keyboard.press('Tab');
  await expect(focused).toHaveAccessibleName('Save');
  await keyboard.press('Enter');
  await expect(testedRow.locator('.bg-tile-status-pink')).toHaveCount(1);
  await expectAccessible(page);

  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR');
  const testedColumn = page.getByRole('heading', { name: /Tested/ });
  await expect(testedColumn).toBeVisible();
  await expect(testedColumn.locator('.bg-tile-status-pink')).toHaveCount(1);
});
