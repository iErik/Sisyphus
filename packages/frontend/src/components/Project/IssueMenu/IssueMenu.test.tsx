import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { issues, status } from '../../../testing/issues.ts';
import { mockFetch, openApp, project } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');
const TODO = status('To do', 'NOT_STARTED', issues(1, 2));
const DONE = status('Done', 'DONE', issues(3));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
  setClipboard(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'execCommand');
});
function setClipboard(clipboard: object | undefined) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
}
function copyWithClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  setClipboard({ writeText });
  return writeText;
}
function open(path = '/projects/BLDR') {
  answerProjects(fetchMock, [BOULDER], [TODO, DONE]);
  openApp(path);
}
const row = (number: number) => screen.findByRole('link', { name: new RegExp(`BLDR-${number.toString()}\\D`) });
const press = (key: string, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key });
async function menuFromMore(id = 'BLDR-1') {
  const panel = within(await screen.findByRole('region', { name: `Issue ${id}` }));
  const button = await panel.findByRole('button', { name: `Actions for ${id}` });
  button.focus();
  fireEvent.click(button);
  return { button, menu: await screen.findByRole('menu') };
}

test('opens from the panel with its copy actions and keys, and copies each one', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const writeText = copyWithClipboard();
  const first = await menuFromMore();
  expect(within(first.menu).getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Copy linkU', 'Copy IDI', 'Copy branch nameB']);
  fireEvent.keyDown(first.menu, { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(document.activeElement).toBe(first.button);
  for (const [label, expected, message] of [
    ['Copy link', 'https://sisyphus.example.com/projects/BLDR/issue/BLDR-1', 'Link copied'],
    ['Copy ID', 'BLDR-1', 'ID copied'],
    ['Copy branch name', 'bldr-1-push-1', 'Branch name copied'],
  ] as const) {
    const { button, menu } = await menuFromMore();
    fireEvent.click(within(menu).getByText(label));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith(expected); });
    const toast = await screen.findByText(message);
    expect(toast.closest('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(document.activeElement).toBe(button);
  }
});

test('the keys act on the focused row, or the open issue, and never while typing or in a menu', async () => {
  open('/projects/BLDR');
  const link = await row(1);
  link.focus();
  press('.');
  fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(document.activeElement).toBe(link);
  const writeText = copyWithClipboard();
  for (const [key, expected, message] of [
    ['i', 'BLDR-1', 'ID copied'],
    ['b', 'bldr-1-push-1', 'Branch name copied'],
    ['u', 'https://sisyphus.example.com/projects/BLDR/issue/BLDR-1', 'Link copied'],
  ] as const) {
    press(key);
    await screen.findByText(message);
    expect(writeText).toHaveBeenLastCalledWith(expected);
  }
  cleanup();
  open('/projects/BLDR/issue/BLDR-1');
  await screen.findByRole('heading', { name: 'Push 1' });
  const openIssueCopy = copyWithClipboard();
  press('u', document.body);
  await screen.findByText('Link copied');
  expect(openIssueCopy).toHaveBeenLastCalledWith('https://sisyphus.example.com/projects/BLDR/issue/BLDR-1');
  const field = document.createElement('input');
  document.body.append(field);
  field.focus();
  press('i', field);
  expect(openIssueCopy).toHaveBeenCalledTimes(1);
  field.remove();
  const { menu } = await menuFromMore();
  press('u', menu);
  expect(openIssueCopy).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('menu')).toBe(menu);
});

test('opens on a right-click on a row and on a card, without the browser’s menu', async () => {
  open('/projects/BLDR');
  const link = await row(1);
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 30, clientY: 40 });
  expect(link.dispatchEvent(event)).toBe(false);
  expect(within(await screen.findByRole('menu')).getByText('Copy link')).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  cleanup();
  localStorage.setItem('sisyphus.project-view.BLDR', 'board');
  open('/projects/BLDR');
  const board = await screen.findByRole('region', { name: 'Board' });
  fireEvent.contextMenu(within(board).getByRole('link', { name: /BLDR-1/ }), { button: 2, clientX: 30, clientY: 40 });
  expect(within(await screen.findByRole('menu')).getByText('Copy branch name')).toBeTruthy();
});

test('opens from the large window, also with ., and keeps the window open', async () => {
  open('/projects/BLDR/issue/BLDR-1?expanded=true');
  const dialog = await screen.findByRole('dialog', { name: 'Issue BLDR-1' });
  await within(dialog).findByRole('heading', { name: 'Push 1' });
  fireEvent.click(await within(dialog).findByRole('button', { name: 'Actions for BLDR-1' }));
  await screen.findByRole('menu');
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBe(dialog);
  press('.', dialog);
  await screen.findByRole('menu');
  const writeText = copyWithClipboard();
  fireEvent.click(screen.getByText('Copy link'));
  await within(dialog).findByText('Link copied');
  expect(writeText).toHaveBeenCalledWith('https://sisyphus.example.com/projects/BLDR/issue/BLDR-1');
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBe(dialog);
});
