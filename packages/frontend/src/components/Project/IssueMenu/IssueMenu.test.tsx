import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { issues, status } from '../../../testing/issues.ts';
import { mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');
const TODO = status('To do', 'NOT_STARTED', issues(1, 2));
const DONE = status('Done', 'DONE', issues(3));
const LINK = 'https://sisyphus.example.com/projects/BLDR/issue/BLDR-1';
const DELETE_SHORTCUT = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? '⌫' : 'Backspace';
const setClipboard = (value: object | undefined) => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value }); };
const copyWithClipboard = () => { const writeText = vi.fn().mockResolvedValue(undefined); setClipboard({ writeText }); return writeText; };
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
  setClipboard(undefined);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); Reflect.deleteProperty(document, 'execCommand'); });
function open(path = '/projects/BLDR', issueAnswer?: () => Promise<Response>) {
  answerProjects(fetchMock, [BOULDER], [TODO, DONE]);
  if (issueAnswer) {
    const rest = fetchMock.getMockImplementation();
    fetchMock.mockImplementation((url, init) => (readQuery(init).name === 'Issue' ? issueAnswer() : rest?.(url, init) ?? Promise.reject(new Error('Unexpected request'))));
  }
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
  expect(within(first.menu).getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Copy linkU', 'Copy IDI', 'Copy branch nameB', `Delete issue${DELETE_SHORTCUT}`]);
  expect(screen.getAllByRole('button', { name: 'Actions for BLDR-1' })).toEqual([first.button]);
  fireEvent.keyDown(first.menu, { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(document.activeElement).toBe(first.button);
  for (const [label, expected, message] of [['Copy link', LINK, 'Link copied'], ['Copy ID', 'BLDR-1', 'ID copied'], ['Copy branch name', 'bldr-1-push-1', 'Branch name copied']] as const) {
    const { button, menu } = await menuFromMore();
    fireEvent.click(within(menu).getByText(label));
    await waitFor(() => { expect(writeText).toHaveBeenLastCalledWith(expected); });
    expect((await screen.findByText(message)).closest('[role="status"]')?.getAttribute('aria-live')).toBe('polite');
    expect(document.activeElement).toBe(button);
  }
});
test('toggles from its button, and an outside click keeps the focus', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const { button } = await menuFromMore();
  fireEvent.click(button);
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  fireEvent.click(button);
  await screen.findByRole('menu');
  const other = Object.assign(document.createElement('button'), { id: 'other' });
  document.body.append(other);
  other.focus();
  fireEvent.pointerDown(other);
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(document.activeElement).toBe(other);
  other.remove();
});
test('the keys act on the focused row, opening the menu with .', async () => {
  open('/projects/BLDR');
  const link = await row(1);
  link.focus();
  press('.');
  fireEvent.keyDown(await screen.findByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });
  expect(document.activeElement).toBe(link);
  const writeText = copyWithClipboard();
  for (const [key, expected, message] of [['i', 'BLDR-1', 'ID copied'], ['b', 'bldr-1-push-1', 'Branch name copied'], ['u', LINK, 'Link copied']] as const) {
    press(key);
    await screen.findByText(message);
    expect(writeText).toHaveBeenLastCalledWith(expected);
  }
});
test('the keys act on the open issue when no row has the focus', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  await screen.findByRole('heading', { name: 'Push 1' });
  const writeText = copyWithClipboard();
  press('u', document.body);
  await screen.findByText('Link copied');
  expect(writeText).toHaveBeenLastCalledWith(LINK);
});
test('the keys do nothing while typing, in a toolbar or while the menu is open', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  await screen.findByRole('heading', { name: 'Push 1' });
  const writeText = copyWithClipboard();
  const field = document.createElement('input');
  document.body.append(field);
  field.focus();
  press('i', field);
  field.remove();
  const toolbar = document.createElement('div');
  toolbar.setAttribute('role', 'toolbar');
  const bold = Object.assign(document.createElement('button'), { textContent: 'Bold', type: 'button' });
  toolbar.append(bold);
  document.body.append(toolbar);
  bold.focus();
  press('u', bold);
  press('.', bold);
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
  toolbar.remove();
  const { menu } = await menuFromMore();
  press('u', menu);
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.getByRole('menu')).toBe(menu);
});
test('ignores shortcuts for an issue that the server says is gone', async () => {
  const writeText = copyWithClipboard();
  const gone = () => Promise.resolve(Response.json({ errors: [{ message: 'Gone', extensions: { code: 'NOT_FOUND' } }] }));
  open('/projects/BLDR/issue/BLDR-1', gone);
  await screen.findByRole('heading', { name: 'This issue doesn’t exist' });
  press('u', document.body);
  press('.', document.body);
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.queryByRole('menu')).toBeNull();
});
test('opens on a right-click on a row and on Ctrl+Click or the keyboard on a card', async () => {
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
  fireEvent.contextMenu(within(board).getByRole('link', { name: /BLDR-1/ }), { button: 0 });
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
  expect(writeText).toHaveBeenCalledWith(LINK);
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBe(dialog);
});
test('moves an active toast into the large window and back when it closes', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  await screen.findByRole('heading', { name: 'Push 1' });
  copyWithClipboard();
  press('u', document.body);
  await screen.findByText('Link copied');
  fireEvent.click(screen.getByRole('button', { name: 'Expand issue' }));
  const dialog = await screen.findByRole('dialog', { name: 'Issue BLDR-1' });
  await within(dialog).findByText('Link copied');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Back to panel' }));
  await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  await screen.findByText('Link copied');
});
