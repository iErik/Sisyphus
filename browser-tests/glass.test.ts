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
    expect(look.shadow).not.toContain('16px');
    expect(look.shadow).toContain('4px');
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
  const openCard = page.locator('[data-row][aria-current="page"]');
  await expect(openCard).toHaveCount(1);
  expect(await openCard.evaluate((node) => getComputedStyle(node).boxShadow)).toContain('5px');
  const cardScroller = openCard.locator('xpath=ancestor::*[@role="group"]');
  expect(
    await cardScroller.evaluate((node) => {
      const style = getComputedStyle(node);
      return [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft];
    }),
  ).toEqual(['6px', '6px', '6px', '6px']);
  const panel = page.getByRole('region', { name: 'Issue BLDR-1' });
  await expect(panel).toHaveAttribute('data-status', 'true');
  expect(await panel.evaluate((node) => getComputedStyle(node).boxShadow)).toContain('inset');

  const switchLayout = () =>
    page.locator('[role="group"][aria-label="View"]').evaluate((group) => {
      const size = (element: Element) => {
        const { width, height } = element.getBoundingClientRect();
        return { width, height };
      };
      return { switch: size(group), options: [...group.querySelectorAll('button')].map(size) };
    });
  const boardSwitch = await switchLayout();

  // In the list, the open row glows without a colored light at its right edge.
  await listButton.click();
  expect(await switchLayout()).toEqual(boardSwitch);
  const topLine = page.locator('div[class*="list-top-line"][aria-hidden="true"]');
  expect(
    await topLine.evaluate((node) => {
      const style = getComputedStyle(node);
      return { position: style.position, zIndex: style.zIndex, pointerEvents: style.pointerEvents, shadow: style.boxShadow };
    }),
  ).toMatchObject({ position: 'absolute', zIndex: '1', pointerEvents: 'none', shadow: expect.stringContaining('inset') });
  const row = page.getByRole('link', { name: /BLDR-1/ });
  await expect(row).toHaveAttribute('aria-current', 'page');
  const rowStyle = await row.evaluate((node) => {
    const style = getComputedStyle(node);
    return { background: style.backgroundImage, shadow: style.boxShadow };
  });
  expect(rowStyle.shadow).not.toContain('14px');
  expect(rowStyle.shadow).toContain('8px');
  expect(rowStyle.background).toContain('linear-gradient');
  expect(rowStyle.background).not.toContain('radial-gradient');
  const listBox = row.locator('xpath=ancestor::div[contains(@class,"glass-list")]');
  expect(
    await listBox.evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundImage, paddingLeft: style.paddingLeft, paddingRight: style.paddingRight };
    }),
  ).toEqual({ background: expect.stringContaining('linear-gradient'), paddingLeft: '10px', paddingRight: '10px' });

  // The sticky heading matches the glass list over the page light, and its button uses the new hover.
  const heading = page.getByRole('heading', { name: 'In progress', exact: true });
  const headingStyle = await heading.evaluate((node) => {
    const style = getComputedStyle(node);
    return {
      background: style.backgroundColor,
      image: style.backgroundImage,
      attachment: style.backgroundAttachment,
    };
  });
  expect(headingStyle).toMatchObject({ background: 'rgb(5, 5, 7)', attachment: 'scroll, fixed' });
  expect(headingStyle.image).toContain('radial-gradient');
  await heading.getByRole('button').hover();
  const headingHover = await heading
    .getByRole('button')
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(headingHover).not.toBe('rgba(0, 0, 0, 0)');
  expect(headingHover).not.toBe('rgb(23, 23, 29)');
});
