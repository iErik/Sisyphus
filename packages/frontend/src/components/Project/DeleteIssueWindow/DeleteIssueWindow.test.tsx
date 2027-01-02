import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { issues, status, type FakeStatus } from '../../../testing/issues.ts';
import type { ListedIssue } from '../../../utils/issues.ts';
import { mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = { ...project('Boulder', 'BLDR'), openIssueCount: 3 };

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const row = (number: number) => screen.findByRole('link', { name: new RegExp(`BLDR-${number.toString()}\\D`) });
const panel = (id = 'BLDR-1') => screen.findByRole('region', { name: `Issue ${id}` });
const dialog = (id = 'BLDR-1') => screen.findByRole('dialog', { name: `Delete ${id}?` });
const address = () => window.location.pathname + window.location.search;
const press = (key: string, target: Element = document.activeElement ?? document.body) => fireEvent.keyDown(target, { key });

interface OpenOptions {
  statuses?: FakeStatus[];
  path?: string;
  issueAnswer?: () => Promise<Response>;
  deleteAnswer?: (id: string) => Promise<Response>;
  onDelete?: (id: string) => void;
}

function open(options: OpenOptions = {}) {
  const statuses = options.statuses ?? [status('To do', 'NOT_STARTED', issues(1, 2)), status('Done', 'DONE', issues(3))];
  const boulder = { ...BOULDER };
  const projects = [boulder];
  answerProjects(fetchMock, projects, statuses);
  const answer = fetchMock.getMockImplementation() ?? (() => Promise.reject(new Error('Unexpected')));
  const deleted: string[] = [];
  const remove = (id: string) => {
    const wasOpen = isOpen(statuses, id);
    for (const one of statuses) one.issues = one.issues.filter((issue) => issue.id !== id);
    if (wasOpen) boulder.openIssueCount = Math.max(0, boulder.openIssueCount - 1);
  };
  fetchMock.mockImplementation(async (url, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'DeleteIssue') {
      const { id } = variables as { id: string };
      deleted.push(id);
      if (options.deleteAnswer) {
        const response = await options.deleteAnswer(id);
        const body = (await response.clone().json()) as { data?: { deleteIssue?: string }; errors?: { extensions?: { code?: string } }[] };
        if (body.data?.deleteIssue || body.errors?.some((error) => error.extensions?.code === 'NOT_FOUND')) {
          options.onDelete?.(id);
          remove(id);
        }
        return response;
      }
      options.onDelete?.(id);
      remove(id);
      return Response.json({ data: { deleteIssue: id } });
    }
    if (name === 'Issue' && options.issueAnswer) return options.issueAnswer();
    return answer(url, init);
  });
  openApp(options.path ?? '/projects/BLDR');
  return { deleted, boulder, statuses };
}
function isOpen(statuses: FakeStatus[], id: string): boolean {
  return statuses.some((one) => (one.category === 'NOT_STARTED' || one.category === 'ACTIVE') && one.issues.some((issue) => issue.id === id));
}
async function openMenu(id = 'BLDR-1') {
  const region = within(await panel(id));
  const button = await region.findByRole('button', { name: `Actions for ${id}` });
  button.focus();
  fireEvent.click(button);
  const menu = await screen.findByRole('menu');
  return { button, menu };
}
async function openDeleteFromMenu(id = 'BLDR-1') {
  const { menu } = await openMenu(id);
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete issue/ }));
  return dialog(id);
}
async function deleteNow(id = 'BLDR-1') {
  const confirmation = await dialog(id);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  return confirmation;
}

test('opens with Cancel focused, and deleting the open issue updates counts, closes it and shows the toast', async () => {
  const { deleted } = open();
  await row(1);
  fireEvent.click(await row(1));
  await panel();
  const confirmation = await openDeleteFromMenu();
  expect(confirmation.textContent).toContain('“Push 1” is gone for good. Its ID is never used again. To keep its history, change its status to Canceled instead.');
  const cancel = within(confirmation).getByRole('button', { name: 'Cancel' });
  expect(document.activeElement).toBe(cancel);
  // Enter right after opening doesn't delete.
  press('Enter', confirmation);
  expect(deleted).toEqual([]);
  expect(screen.getByRole('dialog')).toBe(confirmation);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(deleted).toEqual(['BLDR-1']);
  expect(screen.queryByRole('link', { name: /BLDR-1/ })).toBeNull();
  expect(await row(2)).toBeTruthy();
  expect(screen.getByRole('list', { name: 'Statuses' }).textContent).toContain('To do 1');
  expect(await screen.findByText('BLDR-1 was deleted')).toBeTruthy();
  expect((await row(2)).matches(':focus')).toBe(true);
  expect(address()).toBe('/projects/BLDR');
  expect(screen.queryByRole('region', { name: 'Issue BLDR-1' })).toBeNull();
  window.history.back();
  await waitFor(() => {
    expect(address()).toBe('/projects/BLDR');
  });
  expect(screen.queryByRole('region', { name: 'Issue BLDR-1' })).toBeNull();
});

test('deleting a focused issue keeps another open panel, and Backspace or Delete opens the confirmation', async () => {
  open();
  fireEvent.click(await row(1));
  await panel('BLDR-1');
  const second = await row(2);
  second.focus();
  press('Backspace', second);
  const confirmation = await dialog('BLDR-2');
  expect(within(confirmation).getByRole('button', { name: 'Cancel' })).toBe(document.activeElement);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(screen.queryByRole('link', { name: /BLDR-2/ })).toBeNull();
  expect(await panel('BLDR-1')).toBeTruthy();
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1');
  expect((await row(1)).matches(':focus')).toBe(true);
  await row(1);
  press('Delete', document.body);
  await dialog('BLDR-1');
});

test('focuses the previous issue after the last one, or the project heading when none is left', async () => {
  open({ statuses: [status('To do', 'NOT_STARTED', issues(1))] });
  await row(1);
  fireEvent.click(await row(1));
  await panel();
  press('Delete', document.body);
  await deleteNow();
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: /BLDR-1/ })).toBeNull();
  });
  expect(await screen.findByRole('heading', { name: 'Boulder' })).toBe(document.activeElement);
});

test.each([
  {
    name: 'in a collapsed group',
    statuses: [status('To do', 'NOT_STARTED', issues(1, 2)), status('Done', 'DONE', issues(3))],
    number: 3,
  },
  {
    name: 'beyond the loaded part',
    statuses: [status('To do', 'NOT_STARTED', issues(1, 2, 3, 4))],
    number: 4,
  },
])('focuses the project heading when the deleted open issue is $name, outside the loaded order', async ({ statuses, number }) => {
  const id = `BLDR-${number.toString()}`;
  open({ statuses, path: `/projects/BLDR/issue/${id}` });
  await within(await panel(id)).findByRole('heading', { name: `Push ${number.toString()}` });
  await row(1);
  press('Delete', document.body);
  await deleteNow(id);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Boulder' }));
  });
});

test('focuses the previous issue when there is no next one', async () => {
  open({ statuses: [status('To do', 'NOT_STARTED', issues(1, 2))] });
  const second = await row(2);
  fireEvent.click(second);
  await panel('BLDR-2');
  press('Backspace', document.body);
  await deleteNow('BLDR-2');
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: /BLDR-2/ })).toBeNull();
  });
  expect((await row(1)).matches(':focus')).toBe(true);
});

test('opens from the large window and shows the toast on the page afterwards', async () => {
  open({ path: '/projects/BLDR/issue/BLDR-1?expanded=true' });
  const large = await screen.findByRole('dialog', { name: 'Issue BLDR-1' });
  await within(large).findByRole('heading', { name: 'Push 1' });
  press('Backspace', large);
  const confirmation = await dialog('BLDR-1');
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Issue BLDR-1' })).toBeNull();
  });
  await screen.findByText('BLDR-1 was deleted');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect((await row(2)).matches(':focus')).toBe(true);
  expect(address()).toBe('/projects/BLDR');
});

test('keeps the window open when the server refuses, and does not send twice while deleting', async () => {
  const waiting = Promise.withResolvers<Response>();
  let fail = true;
  const { deleted } = open({
    deleteAnswer: () => {
      if (fail) return Promise.resolve(Response.json({ errors: [{ message: 'Only an admin or whoever created an issue can delete it.', extensions: { code: 'NOT_ALLOWED' } }] }));
      return waiting.promise;
    },
  });
  await row(1);
  fireEvent.click(await row(1));
  await panel();
  const confirmation = await openDeleteFromMenu();
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  expect((await within(confirmation).findByRole('alert')).textContent).toContain('Only an admin or whoever created an issue can delete it.');
  expect(screen.getByRole('dialog')).toBe(confirmation);
  fail = false;
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Delete issue' }));
  await within(confirmation).findByRole('button', { name: 'Deleting…' });
  expect(within(confirmation).getByRole('button', { name: 'Cancel' }).getAttribute('aria-disabled')).toBe('true');
  pressEscape(confirmation as HTMLDialogElement);
  expect(screen.getByRole('dialog')).toBe(confirmation);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('dialog')).toBe(confirmation);
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Deleting…' }));
  await waitFor(() => {
    expect(deleted).toEqual(['BLDR-1', 'BLDR-1']);
  });
  waiting.resolve(Response.json({ data: { deleteIssue: 'BLDR-1' } }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

test('treats NOT_FOUND as already deleted, and closes with Cancel or Escape returning the focus', async () => {
  open({
    deleteAnswer: () => Promise.resolve(Response.json({ errors: [{ message: 'There is no issue with this ID.', extensions: { code: 'NOT_FOUND' } }] })),
  });
  const first = await row(1);
  first.focus();
  fireEvent.contextMenu(first);
  fireEvent.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Delete issue/ }));
  const confirmation = await dialog('BLDR-1');
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(first);
  first.focus();
  press('Backspace', first);
  const again = await dialog('BLDR-1');
  pressEscape(again as HTMLDialogElement);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(document.activeElement).toBe(first);
  press('Backspace', first);
  await deleteNow();
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: /BLDR-1/ })).toBeNull();
  });
  await screen.findByText('BLDR-1 was deleted');
});

test('returns the focus to the menu button after Cancel and still returns it when the menu closes later', async () => {
  open({ path: '/projects/BLDR/issue/BLDR-1' });
  const { button, menu } = await openMenu();
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete issue/ }));
  const confirmation = await dialog();
  fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  const reopened = await screen.findByRole('menu');
  fireEvent.keyDown(reopened, { key: 'Escape' });
  await waitFor(() => {
    expect(screen.queryByRole('menu')).toBeNull();
  });
  expect(document.activeElement).toBe(button);
});

test('disables deleting while the server is away, and hides it when the issue may not be deleted', async () => {
  open();
  const first = await row(1);
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  window.dispatchEvent(new Event('visibilitychange'));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Can’t reach the server');
  first.focus();
  press('Backspace', first);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.contextMenu(first);
  const menu = await screen.findByRole('menu');
  expect(within(menu).getByRole('menuitem', { name: /Delete issue/ }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.keyDown(menu, { key: 'Escape' });
  await waitFor(() => {
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

test('hides Delete issue when the server says it may not be deleted', async () => {
  const locked: ListedIssue[] = issues(1, 2).map((issue) => ({ ...issue, canDelete: false }));
  open({ statuses: [status('To do', 'NOT_STARTED', locked)] });
  const first = await row(1);
  first.focus();
  press('Backspace', first);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(await row(1));
  await panel();
  const { menu } = await openMenu();
  expect(within(menu).getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Copy linkU', 'Copy IDI', 'Copy branch nameB']);
});
