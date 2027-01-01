import { expect } from '@playwright/test';
import { createAccount } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject, createStatus } from './projects.ts';

test('gives statuses, cards, rows, the switch and the panel the new glass look', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createStatus(page, 'BLDR', 'Waiting', 'PINK');
  await createStatus(page, 'BLDR', 'Blocked', 'ORANGE');
  await createIssue(page, 'BLDR', 'Push the boulder', 'In progress');
  await createIssue(page, 'BLDR', 'Look up', 'In review');
  await createIssue(page, 'BLDR', 'Wait', 'Waiting');
  await createIssue(page, 'BLDR', 'Check', 'To do');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/projects/BLDR');

  const headers = page.locator('section[data-column] > h2 > div');
  await expect(headers).toHaveCount(8);
  const looks = await headers.evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      return {
        name: node.textContent,
        background: style.backgroundImage,
        shadow: style.boxShadow,
        tone: style.getPropertyValue('--status-bright').trim(),
        after: getComputedStyle(node, '::after').backgroundColor,
      };
    }),
  );
  expect(new Set(looks.map(({ background }) => background)).size).toBe(8);
  for (const look of looks) {
    expect(look.background).not.toBe('none');
    expect(look.shadow).not.toBe('none');
    expect(look.tone).not.toBe('');
  }
  // A status with no issues is darker, with color still behind its text.
  for (const name of ['Backlog 0', 'Done 0', 'Canceled 0', 'Blocked 0']) {
    expect(looks.find((look) => look.name === name)?.after).not.toBe('rgba(0, 0, 0, 0)');
  }
  expect(looks.find((look) => look.name.startsWith('In progress'))?.after).toBe('rgba(0, 0, 0, 0)');

  const active = page.locator('[data-row][data-active]');
  await expect(active).toHaveCount(3);
  for (const card of await active.all()) {
    expect(await card.evaluate((node) => getComputedStyle(node).boxShadow)).not.toBe('none');
  }
  await expect(page.locator('[data-row]').filter({ hasText: 'Check' })).not.toHaveAttribute('data-active');

  const boardButton = page.getByRole('button', { name: 'Board', exact: true });
  const listButton = page.getByRole('button', { name: 'List', exact: true });
  expect(await boardButton.evaluate((node) => getComputedStyle(node).backgroundImage)).not.toBe('none');
  expect(await listButton.evaluate((node) => getComputedStyle(node).backgroundImage)).toBe('none');
  await listButton.hover();
  expect(await listButton.evaluate((node) => getComputedStyle(node).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');

  // The open card and the panel glow in the color of their status.
  await page.goto('/projects/BLDR/issue/BLDR-1');
  await expect(page.locator('[data-row][aria-current="true"]')).toHaveCount(1);
  expect(
    await page.locator('[data-row][aria-current="true"]').evaluate((node) => getComputedStyle(node).boxShadow),
  ).not.toBe('none');
  const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
  await expect(panel).toHaveAttribute('data-status', 'true');
  expect(await panel.evaluate((node) => getComputedStyle(node).boxShadow)).toContain('inset');

  // In the list, the open row glows without a colored light at its right edge.
  await listButton.click();
  const row = page.getByRole('link', { name: /BLDR-1/ });
  await expect(row).toHaveAttribute('aria-current', 'page');
  const rowStyle = await row.evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundImage, shadow: style.boxShadow };
  });
  expect(rowStyle.shadow).not.toBe('none');
  expect(rowStyle.background).toContain('linear-gradient');
  expect(rowStyle.background).not.toContain('radial-gradient');
  expect(
    await row
      .locator('xpath=ancestor::div[contains(@class,"glass-list")]')
      .evaluate((node) => getComputedStyle(node).backgroundImage),
  ).toContain('linear-gradient');
});
