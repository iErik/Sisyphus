import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, GRACE, inviteGrace, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createProject } from './projects.ts';

test('switches projects with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  for (const [name, prefix] of [['Boulder', 'BLDR'], ['Field notes', 'FN']] as const) {
    await createProject(page, name, prefix);
  }
  await page.reload();
  await expect(page.getByRole('listitem')).toHaveText(['Boulder0 open', 'Field notes0 open']);
  await expect(page.getByRole('link', { name: 'Boulder 0 open', exact: true })).toBeVisible();
  await expectAccessible(page);

  const { keyboard } = page;
  const focused = page.locator(':focus');
  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Enter']) await keyboard.press(key);
  await expect(page).toHaveURL('/projects/BLDR');
  await expect(page.getByText('No issues yet')).toBeVisible();
  const button = page.getByRole('button', { name: 'Boulder, project menu' });
  await button.focus();
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Find a project');
  await expect(page.getByRole('option', { selected: true })).toHaveText('Boulder0 open');
  await expectAccessible(page);

  // Already there while it's empty, because screen readers only announce changes inside it.
  const status = page.getByRole('dialog', { name: 'Project menu' }).getByRole('status');
  await expect(status).toHaveText('');
  await keyboard.type('nothing');
  await expect(status).toHaveText('No project matches.');

  await keyboard.press('Escape');
  await expect(button).toBeFocused();
  await keyboard.press('Enter');
  await keyboard.press('ArrowDown');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/FN');
  // The button is still there, with the name of the next project.
  await expect(focused).toHaveAccessibleName('Field notes, project menu');
  await expect(page.getByRole('heading', { name: 'Field notes' })).toBeVisible();

  // Fails if anything covers the menu.
  await page.getByRole('button', { name: /project menu$/ }).click();
  await page.getByRole('option', { name: 'Boulder' }).click();
  await expect(page).toHaveURL('/projects/BLDR');
  await page.goBack();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Boulder' })).toBeVisible();
});

test('opens the address of a project after signing in, and after a reload', async ({ page, context }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await context.clearCookies();
  await page.goto('/projects/bldr');
  await signIn(page);
  await expect(page).toHaveURL('/projects/BLDR');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Boulder' })).toBeVisible();
});

test('keeps a long menu on the screen, and scrolls to the project that the keys reach', async ({ page }) => {
  await createAccount(page);
  for (let number = 10; number < 25; number++) {
    await createProject(page, `Project ${number.toString()} ${'with a long name '.repeat(4)}`, `P${number.toString()}`);
  }
  await page.setViewportSize({ width: 360, height: 400 });
  await page.goto('/projects/P10');
  await page.getByRole('button', { name: /project menu$/ }).click();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('option', { name: 'Home' })).toBeInViewport({ ratio: 1 });
  const menu = await page.getByRole('dialog', { name: 'Project menu' }).boundingBox();
  expect((menu?.y ?? 0) + (menu?.height ?? 400)).toBeLessThanOrEqual(400);
  expect((menu?.x ?? 0) + (menu?.width ?? 360)).toBeLessThanOrEqual(360);
  // Nothing sticks out of the page either.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByRole('option', { name: 'Home' }).click();
  await expect(page).toHaveURL('/');
});

test('creates projects with the keyboard alone, from a new installation', async ({ page }) => {
  await createAccount(page);
  const { keyboard } = page;
  const focused = page.locator(':focus');
  const button = page.getByRole('button', { name: 'Create your first project' });
  await expect(button).toBeFocused();
  await expectAccessible(page);
  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Name');
  await expectAccessible(page);
  await keyboard.press('Escape');
  await expect(button).toBeFocused();
  // The browser gives the focus back just before the page knows that the window closed.
  await expect(page.locator('dialog')).toHaveCount(0);

  await keyboard.press('Enter');
  await expect(focused).toHaveAccessibleName('Name');
  await keyboard.type('Reading list');
  await expect(page.getByLabel('Issue prefix')).toHaveValue('READ');
  for (const key of ['Tab', 'Tab', 'ArrowRight', 'Enter']) await keyboard.press(key);
  await expect(page).toHaveURL('/projects/READ');
  await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();

  const menu = page.getByRole('button', { name: 'Reading list, project menu' });
  const openWindow = async () => {
    await menu.focus();
    await keyboard.press('Enter');
    await expect(focused).toHaveAccessibleName('Find a project');
    for (const key of ['ArrowUp', 'Enter']) await keyboard.press(key);
    await expect(focused).toHaveAccessibleName('Name');
  };
  await openWindow();
  // The first project has blue.
  await expect(page.getByRole('radio', { name: 'Orange' })).toBeChecked();
  await keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.locator('dialog')).toHaveCount(0);

  await openWindow();
  await page.setViewportSize({ width: 360, height: 400 });
  await keyboard.type('Homelab');
  await page.getByLabel('Issue prefix').fill('read');
  await keyboard.press('Enter');
  await expect(page.getByText('Reading list uses this prefix. Choose another one.')).toBeVisible();
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.getByLabel('Issue prefix').fill('lab');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page).toHaveURL('/projects/LAB');
  await expect(page.getByRole('button', { name: 'Homelab, project menu' })).toBeFocused();
});

test('tells a member that an admin has to create the first project', async ({ page }) => {
  await createAccount(page);
  await inviteGrace(page);
  await page.goto('/');
  await signIn(page, GRACE);
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible();
  await expectAccessible(page);
});
