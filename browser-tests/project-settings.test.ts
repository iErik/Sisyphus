import { expect, type Page } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject, createStatus } from './projects.ts';

async function archiveProject(page: Page, prefix: string) {
  await page.goto(`/projects/${prefix}/settings`);
  await page.getByRole('button', { name: 'Archive project' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Archive project' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
}

const linkHrefs = (page: Page) =>
  page.locator('ul > li a[target="_blank"]').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
const menuLinkHrefs = (page: Page) =>
  page.locator('[role="option"][target="_blank"]').evaluateAll((links) => links.map((link) => link.getAttribute('href')));

async function addLink(page: Page, name: string, address: string) {
  await page.getByRole('button', { name: 'Add link' }).click();
  await page.getByLabel('Address').fill(address);
  await page.getByLabel('Name (optional)').fill(name);
  await page.getByRole('button', { name: 'Add link' }).last().click();
  await expect(page.getByRole('link', { name: new RegExp(`^${name}`) })).toBeVisible();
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

test('reorders links with the keyboard and mouse, and announces each move', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR/settings');
  const links = [['One', 'https://one.example.com'], ['Two', 'https://two.example.com'], ['Three', 'https://three.example.com']] as const;
  for (const [name, address] of links) await addLink(page, name, address);
  const moves: string[] = [];
  page.on('request', (request) => {
    if (request.postData()?.includes('moveProjectLink')) moves.push(request.postData() ?? '');
  });
  const live = page.locator('[role="status"][aria-live="assertive"]');
  const one = page.getByRole('button', { name: 'Reorder One' });
  const three = page.getByRole('button', { name: 'Reorder Three' });
  await one.focus();
  await page.keyboard.press('Enter');
  await expect(live).toHaveText('');
  await page.keyboard.press('Space');
  await expect(live).toHaveText('Lifted One, position 1 of 3.');
  await page.waitForTimeout(50);
  await page.keyboard.press('Tab');
  await expect(live).toHaveText('Lifted One, position 1 of 3.');
  await page.keyboard.press('ArrowDown');
  await expect(live).toHaveText('One, position 2 of 3.');
  await page.keyboard.press('Escape');
  await expect(live).toHaveText('Move canceled. One is back at position 1 of 3.');
  await expect(one).toBeFocused();
  expect(await linkHrefs(page)).toEqual([links[0][1], links[1][1], links[2][1]]);
  expect(moves).toEqual([]);
  await page.keyboard.press('Space');
  await expect(live).toHaveText('Lifted One, position 1 of 3.');
  await page.waitForTimeout(50);
  await page.keyboard.press('Enter');
  await expect(live).toHaveText('No move. One stayed at position 1 of 3.');
  expect(moves).toEqual([]);

  await three.focus();
  await page.keyboard.press('Space');
  await expect(live).toHaveText('Lifted Three, position 3 of 3.');
  await page.waitForTimeout(50);
  await page.keyboard.press('ArrowUp');
  await expect(live).toHaveText('Three, position 2 of 3.');
  await page.keyboard.press('ArrowUp');
  await expect(live).toHaveText('Three, position 1 of 3.');
  expect(moves).toEqual([]);
  await page.keyboard.press('Enter');
  await expect(live).toHaveText('Moved Three to position 1 of 3.');
  await expect(three).toBeFocused();
  await expect.poll(() => linkHrefs(page)).toEqual([links[2][1], links[0][1], links[1][1]]);
  await expect.poll(() => moves.length).toBe(1);
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await expect(page.locator('[role="option"][target="_blank"]')).toHaveCount(3);
  expect(await menuLinkHrefs(page)).toEqual([links[2][1], links[0][1], links[1][1]]);
  await expectAccessible(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('combobox')).toBeHidden();

  const two = page.getByRole('button', { name: 'Reorder Two' });
  await two.scrollIntoViewIfNeeded();
  const from = await two.boundingBox();
  const to = await three.boundingBox();
  if (!from || !to) throw new Error('Expected link handles');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => linkHrefs(page)).toEqual([links[1][1], links[2][1], links[0][1]]);
  await expect.poll(() => moves.length).toBe(2);
  await expectAccessible(page);
});

test('shows a move at once, and undoes it with a reason if the server refuses', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await page.goto('/projects/BLDR/settings');
  await addLink(page, 'One', 'https://one.example.com');
  await addLink(page, 'Two', 'https://two.example.com');
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => { release = resolve; });
  let refused = false;
  await page.route('**/graphql', async (route) => {
    if (route.request().postData()?.includes('moveProjectLink')) {
      refused = true;
      await waiting;
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ errors: [{ message: 'This link is no longer there.', extensions: { code: 'NOT_FOUND' } }] }) });
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Reorder Two' }).focus();
  const live = page.locator('[role="status"][aria-live="assertive"]');
  await page.keyboard.press('Space');
  await expect(live).toHaveText('Lifted Two, position 2 of 2.');
  await page.waitForTimeout(50);
  await page.keyboard.press('ArrowUp');
  await expect(live).toHaveText('Two, position 1 of 2.');
  await page.keyboard.press('Enter');
  await expect(live).toHaveText('Moved Two to position 1 of 2.');
  expect(await linkHrefs(page)).toEqual(['https://two.example.com', 'https://one.example.com']);
  await expect.poll(() => refused).toBe(true);
  const add = page.getByRole('button', { name: 'Add link' });
  await expect(add).toHaveAttribute('aria-disabled', 'true');
  await add.click({ force: true });
  await expect(page.getByLabel('Address')).toBeHidden();
  await page.getByRole('button', { name: 'Actions for One' }).click();
  for (const name of ['Change', 'Remove']) await expect(page.getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  release();
  await expect(page.getByRole('alert')).toContainText('This link is no longer there.');
  await expect.poll(() => linkHrefs(page)).toEqual(['https://one.example.com', 'https://two.example.com']);
  await expect(page.getByRole('button', { name: 'Reorder Two' })).toBeEnabled();
  await expect(add).toHaveAttribute('aria-disabled', 'false');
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

test('deletes statuses with the keyboard, moving or deleting their issues under the security policy', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Wait 1', 'To do');
  await createIssue(page, 'BLDR', 'Wait 2', 'To do');
  await createIssue(page, 'BLDR', 'Push 1', 'In progress');
  await createIssue(page, 'BLDR', 'Go around', 'Canceled');
  await page.goto('/projects/BLDR');
  await expect(page.getByRole('region', { name: 'Board' }).getByText('Wait 1')).toBeVisible();
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await page.getByRole('option', { name: /^Project settings/ }).click();
  await expect(page).toHaveURL('/projects/BLDR/settings');
  const { keyboard } = page;
  const focused = page.locator(':focus');

  // Backlog's Delete is disabled, with the reason from the design.
  await page.getByRole('button', { name: 'Actions for Backlog' }).focus();
  await keyboard.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: /^Delete/ })).toHaveAttribute('aria-disabled', 'true');
  await expect(menu).toContainText('A project needs at least one status.');
  await keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: 'Actions for Backlog' })).toBeFocused();

  // Delete To do, moving its two issues to In progress from the picker.
  await page.getByRole('button', { name: 'Actions for To do' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Change color' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeFocused();
  await keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete To do?' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('2 issues have this status.');
  await expect(dialog.getByRole('button', { name: /Move issues to/ })).toContainText('Backlog');
  await expectAccessible(page);
  const picker = dialog.getByRole('button', { name: /Move issues to/ });
  await picker.focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitemradio', { name: 'Backlog' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitemradio', { name: 'In progress' })).toBeFocused();
  await keyboard.press('Enter');
  await expect(picker).toContainText('In progress');
  await dialog.getByRole('button', { name: 'Move 2 issues and delete' }).focus();
  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(focused).toHaveAccessibleName('Statuses');
  await expect(page.getByRole('listitem').filter({ hasText: 'To do' })).toHaveCount(0);

  // The board and list update in this tab without reloading, even with no refetch.
  await page.route('**/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (query.includes('query ProjectIssues')) await route.abort();
    else await route.continue();
  });
  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(page.getByRole('region', { name: /^To do/ })).toHaveCount(0);
  const progress = page.getByRole('region', { name: /^In progress/ });
  for (const title of ['Push 1', 'Wait 2', 'Wait 1']) await expect(progress.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('list', { name: 'Statuses' }).getByRole('button', { name: 'In progress 3' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'To do' })).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'In progress' }).getByRole('listitem')).toHaveCount(3);
  await page.unroute('**/graphql');

  // Delete Canceled together with its issue, through the second choice.
  await page.getByRole('button', { name: 'Boulder, project menu' }).click();
  await page.getByRole('option', { name: /^Project settings/ }).click();
  await page.getByRole('button', { name: 'Actions for Canceled' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Change color' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeFocused();
  await keyboard.press('Enter');
  const withIssues = page.getByRole('dialog', { name: 'Delete Canceled?' });
  await withIssues.getByRole('radio', { name: /^Delete the issue too/ }).focus();
  await keyboard.press('Space');
  await expect(withIssues).toContainText('They can’t be restored.');
  await expectAccessible(page);
  const deleteBoth = withIssues.getByRole('button', { name: 'Delete status and 1 issue' });
  await deleteBoth.focus();
  await keyboard.press('Enter');
  await expect(withIssues).toBeHidden();
  await expect(page.getByRole('listitem').filter({ hasText: 'Canceled' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Statuses' })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('list', { name: 'Canceled' })).toHaveCount(0);
  await expect(page.getByText('Go around')).toHaveCount(0);
});

test('asks again when an issue arrives while the delete window is open', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createStatus(page, 'BLDR', 'Waiting');
  await page.goto('/projects/BLDR/settings');
  const { keyboard } = page;
  await page.getByRole('button', { name: 'Actions for Waiting' }).focus();
  await keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Change color' })).toBeFocused();
  await keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: /^Delete/ })).toBeFocused();
  await keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Delete Waiting?' });
  await expect(dialog).toContainText('This status has no issues.');
  await createIssue(page, 'BLDR', 'Arrived', 'Waiting');
  await dialog.getByRole('button', { name: 'Delete status' }).focus();
  await keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('This status now has 1 issue. Nothing was deleted.');
  await expect(dialog).toContainText('1 issue has this status.');
  await expect(dialog.getByRole('radio', { name: /^Move it/ })).toBeChecked();
  await expect(dialog.getByRole('button', { name: /Move issues to/ })).toContainText('In review');
  await expectAccessible(page);
  const move = dialog.getByRole('button', { name: 'Move issue and delete' });
  await move.focus();
  await keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Statuses' })).toBeFocused();
  await expect(page.getByRole('listitem').filter({ hasText: 'Waiting' })).toHaveCount(0);
  await page.goto('/projects/BLDR');
  await expect(page.getByRole('region', { name: /^In review/ }).getByText('Arrived')).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Waiting/ })).toHaveCount(0);
});
