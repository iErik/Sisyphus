import { expect } from '@playwright/test';
import { expectAccessible } from './accessibility.ts';
import { createAccount, signIn } from './accounts.ts';
import { test } from './installation.ts';
import { createIssue, createProject } from './projects.ts';

test('opens issues next to the list with the keyboard alone', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  for (let number = 1; number <= 40; number += 1) await createIssue(page, 'BLDR', `Push ${String(number)}`);
  await createIssue(page, 'BLDR', 'Up the hill, all the way to the top. '.repeat(5).trim(), 'In progress');
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/projects/BLDR');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByText('Push 40')).toBeVisible();

  const { keyboard } = page;
  const focused = page.locator(':focus');
  const panel = page.getByRole('region', { name: /^Issue/ });
  const scrolled = () => page.evaluate(() => window.scrollY);
  for (let count = 1; count <= 31; count += 1) await keyboard.press('j');
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  const before = await scrolled();
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-11');
  await expect(panel.getByRole('heading', { name: 'Push 11' })).toBeInViewport({ ratio: 1 });
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  expect(await scrolled()).toBe(before);
  await expectAccessible(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(960);

  await keyboard.press('j');
  await keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-10');
  await page.goBack();
  await expect(panel.getByRole('heading', { name: 'Push 11' })).toBeVisible();
  await keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(focused).toHaveAccessibleName(/BLDR-11 Push 11/);
  await page.goBack();
  await expect(panel).toBeVisible();

  // The strip never covers the panel, also far down the page. It ends at 58.
  await page.route('**/graphql', (route) => route.abort());
  for (const key of ['j', 'Enter']) await keyboard.press(key);
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  expect((await panel.boundingBox())?.y).toBeGreaterThan(58);
  await keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await page.unroute('**/graphql');
  // An address opens the same, also through sign-in, after a reload and next to the board.
  await page.context().clearCookies();
  await page.goto('/projects/bldr/issue/bldr-41');
  await signIn(page);
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-41');
  await page.reload();
  await expect(panel.getByRole('heading', { name: /^Up the hill/ })).toBeVisible();
  await expect(panel.getByRole('group', { name: 'Details' })).toBeInViewport();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Board' }).click();
  await expect(page.getByRole('region', { name: 'Board' })).toBeVisible();
  await expectAccessible(page);
});

test('shows a description from its Markdown, and never asks another website', async ({ page, baseURL }) => {
  const elsewhere: string[] = [];
  let hasReader = false;
  page.on('request', (request) => {
    hasReader ||= request.url().includes('FormattedMarkdown');
    if (!request.url().startsWith(`${String(baseURL)}/`)) elsewhere.push(request.url());
  });
  page.on('dialog', () => elsewhere.push('a script'));
  const description = [
    '## Up the hill', 'Text can be **bold**, *italic*, ~~crossed out~~ or `code`, with [a link](https://example.com/).',
    '### Lists', '- One\n- Two\n  - Inside two', '1. First\n2. Second', '#### Steps', '- [x] Finished\n- [ ] Still open',
    '> Nobody has documented it.', `\`\`\`js\nconst labels = ${'createLoader('.repeat(20)}\n\`\`\``,
    `| ${'Column | '.repeat(8)}\n|${' -: |'.repeat(8)}\n| ${'queries | '.repeat(8)}`,
    '![A picture](https://example.com/a.png)', '<img src="https://example.com/b.png" onerror="alert(1)">',
    '<script>alert(1)</script>', '[Run](javascript:alert(1))', 'boulder'.repeat(200), `[${'x'.repeat(500)}](https://example.com/)`,
  ].join('\n\n');
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createIssue(page, 'BLDR', 'Push', 'In progress', description);
  await page.setViewportSize({ width: 960, height: 640 });
  // The code that reads Markdown is large, so it waits until someone opens an issue.
  await page.goto('/projects/BLDR');
  await expect(page.getByText('BLDR-1')).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(hasReader).toBe(false);
  await page.goto('/projects/BLDR/issue/BLDR-1');
  const details = page.getByRole('group', { name: 'Details' });
  await expect(details.getByRole('heading', { name: 'Steps 1 of 2' })).toBeVisible();
  await expect(details.getByRole('link', { name: 'A picture' })).toHaveAttribute('href', 'https://example.com/a.png');
  await expect(details.getByText('Run')).not.toHaveRole('link');
  await expect(details.getByText('<script>alert(1)</script>')).toBeVisible();
  expect(hasReader).toBe(true);
  await expectAccessible(page);

  // Only code and tables scroll sideways, never the panel or the page.
  const overflow = (element: Element) => element.scrollWidth - element.clientWidth;
  expect(await page.locator('html').evaluate(overflow)).toBe(0);
  expect(await details.evaluate(overflow)).toBe(0);
  for (const name of ['Code', 'Table']) {
    const box = details.getByRole('group', { name });
    expect(await box.evaluate(overflow)).toBeGreaterThan(0);
    await box.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => box.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  }
  await page.waitForLoadState('networkidle');
  expect(elsewhere).toEqual([]);
});

test('turns issue IDs in descriptions into links with hover and focus previews', async ({ page }) => {
  await createAccount(page);
  await createProject(page, 'Boulder', 'BLDR');
  await createProject(page, 'Homelab', 'LAB');
  await createIssue(page, 'BLDR', 'Target issue', 'To do');
  await createIssue(page, 'BLDR', 'Dropped issue', 'Canceled');
  await createIssue(page, 'LAB', 'Rack wiring', 'In progress');
  const description = [
    '## After BLDR-1',
    'See BLDR-2, LAB-1 and BLDR-99. Not UTF-8, bldr-1, XBLDR-1, BLDR-01 or `BLDR-1`.',
  ].join('\n\n');
  await createIssue(page, 'BLDR', 'Main issue', 'In progress', description);

  await page.goto('/projects/BLDR/issue/BLDR-3');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  const details = page.getByRole('group', { name: 'Details' });
  const link1 = details.getByRole('link', { name: 'BLDR-1' });
  const link2 = details.getByRole('link', { name: 'BLDR-2' });
  const linkOther = details.getByRole('link', { name: 'LAB-1' });
  const linkMissing = details.getByRole('link', { name: 'BLDR-99' });
  await expect(link1).toBeVisible();
  await expect(details.getByRole('link')).toHaveCount(4);

  // Hovering shows the issue's title and status under the server's security policy.
  await link1.hover();
  await expect(page.getByRole('tooltip')).toContainText('Target issue');
  await expect(page.getByRole('tooltip')).toContainText('To do');
  await expectAccessible(page);

  // Focusing a canceled issue and a missing issue shows their previews too.
  await link2.focus();
  await expect(page.getByRole('tooltip')).toContainText('Dropped issue');
  await expect(page.getByRole('tooltip')).toContainText('Canceled');
  await linkMissing.focus();
  await expect(page.getByRole('tooltip')).toContainText('This issue doesn’t exist');

  // Opens an issue of the same project with the keyboard, and Back returns.
  await link1.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-1');
  await expect(page.getByRole('region', { name: 'Issue BLDR-1' }).getByRole('heading', { name: 'Target issue' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/projects/BLDR/issue/BLDR-3');

  // Opens an issue of another project with the mouse.
  await linkOther.click();
  await expect(page).toHaveURL('/projects/LAB/issue/LAB-1');
  await expect(page.getByRole('region', { name: 'Issue LAB-1' }).getByRole('heading', { name: 'Rack wiring' })).toBeVisible();
});
