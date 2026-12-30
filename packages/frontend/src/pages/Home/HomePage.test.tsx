import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ADA, archivedProject, mockFetch, openApp, project, PROJECTS, server } from '../../testing/open-app.tsx';
import { pressEscape } from '../../testing/dialogs.ts';
import { field } from '../../testing/forms.ts';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const EMPTY = { data: { projects: [] } };
afterEach(() => {
  focusManager.setFocused(undefined);
});

test('leads to every project, in the order of the server', async () => {
  answerProjects(fetchMock, [
    { ...project('Homelab', 'HOME'), openIssueCount: 12 },
    project('Boulder', 'BLDR'),
  ]);
  openApp();
  expect(await screen.findByText('Loading projects…')).toBeDefined();
  await screen.findByText('Homelab');
  const links = screen.getAllByRole('listitem').map((item) => item.querySelector('a'));
  expect(links.map((link) => [link?.textContent, link?.getAttribute('href')])).toEqual([
    ['Homelab12 open', '/projects/HOME'],
    ['Boulder0 open', '/projects/BLDR'],
  ]);
  expect(screen.getByRole('status').textContent).toBe('');
});

test('says when the server is unreachable, and can try again', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  fetchMock.mockResolvedValueOnce(Response.json(EMPTY));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { name: 'Sisyphus is ready' });
});

test('shows an error from the server', async () => {
  fetchMock.mockResolvedValue(Response.json({ errors: [{ message: 'Something went wrong' }] }));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
});

test('keeps showing the projects when a later refresh fails', async () => {
  fetchMock.mockResolvedValueOnce(Response.json(PROJECTS));
  openApp();
  await screen.findByText('Boulder');

  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await act(async () => {
    // Coming back to the window refreshes the data.
    focusManager.setFocused(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.getByText('Boulder')).toBeDefined();
  expect(screen.queryByRole('alert')).toBeNull();
});

test('offers members no new project', async () => {
  server.account = { ...ADA, role: 'member' };
  answerProjects(fetchMock, [project('Boulder', 'BLDR')]);
  openApp();
  await screen.findByText('Boulder');
  expect(screen.queryByRole('button', { name: 'New project' })).toBeNull();
});

test('without projects, admins can create the first one', async () => {
  answerProjects(fetchMock, []);
  openApp();
  const button = await screen.findByRole('button', { name: 'Create your first project' });
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'Create your first project' });
  fireEvent.change(field('Name'), { target: { value: 'Homelab' } });

  // Someone else is faster, which keeps what was typed.
  answerProjects(fetchMock, [project('Boulder', 'BLDR')]);
  act(() => {
    focusManager.setFocused(true);
  });
  await screen.findByText('Boulder');
  expect(field('Name').value).toBe('Homelab');
  expect(screen.getByRole('dialog', { name: 'Create your first project' })).toBe(dialog);

  pressEscape(dialog);
  const newButton = screen.getByRole('button', { name: 'New project' });
  expect(document.activeElement).toBe(newButton);
  fireEvent.click(newButton);
  await screen.findByRole('dialog', { name: 'New project' });
});

test('keeps the window for a new project when the list turns out to be empty', async () => {
  let answer: (response: Response) => void = () => undefined;
  fetchMock.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  openApp();
  fireEvent.click(await screen.findByRole('button', { name: 'New project' }));
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'New project' });
  answer(Response.json(EMPTY));
  const button = await screen.findByRole('button', { name: 'Create your first project' });
  expect(screen.getByRole('dialog', { name: 'New project' })).toBe(dialog);

  field('Name').focus();
  pressEscape(dialog);
  expect(document.activeElement).toBe(button);
});

test('without projects, admins can go on to invite people', async () => {
  answerProjects(fetchMock, []);
  openApp();
  fireEvent.click(await screen.findByRole('button', { name: 'Invite people' }));
  await screen.findByRole('dialog', { name: 'Invite someone' });
  expect(window.location.pathname).toBe('/members');
});

test('without projects, members learn that an admin has to create one', async () => {
  server.account = { ...ADA, role: 'member' };
  answerProjects(fetchMock, []);
  openApp();
  // Focused, so that a screen reader reads it.
  expect(await screen.findByRole('heading', { name: 'No projects yet' })).toBe(document.activeElement);
  screen.getByText(/^Only admins can create projects/);
  expect(screen.queryByRole('button', { name: /project|Invite/ })).toBeNull();
});

test('leaves archived projects out if there are others', async () => {
  answerProjects(fetchMock, [project('Boulder', 'BLDR'), archivedProject('Old website', 'OLD')]);
  openApp();
  await screen.findByText('Boulder');
  expect(screen.queryByText(/Old website|Archived/)).toBeNull();
});

test.each(['admin', 'member'] as const)('if every project is archived, shows them to a %s', async (role) => {
  server.account = { ...ADA, role };
  answerProjects(fetchMock, [archivedProject('Kitchen', 'KIT'), archivedProject('Old website', 'OLD')]);
  openApp();
  await screen.findByRole('heading', { name: 'Archived projects' });
  // The other list would be empty.
  expect(screen.getAllByRole('list')).toHaveLength(1);
  expect(screen.getAllByRole('link', { name: /Kitchen|Old/ }).map((link) => link.textContent)).toEqual([
    'Kitchen',
    'Old website',
  ]);
  expect(screen.queryByText(/first project|No projects yet/)).toBeNull();
  const names = screen.queryAllByRole('button', { name: /project$|Restore/ }).map((button) => button.textContent);
  expect(names).toEqual(role === 'admin' ? ['New project', 'Restore', 'Restore'] : []);
  if (role === 'member') return;

  const restore = screen.getByRole('button', { name: 'Restore Old website' });
  restore.focus();
  fireEvent.click(restore);
  await screen.findByText('0 open');
  expect(screen.getByRole('link', { name: /^Old website/ }).getAttribute('href')).toBe('/projects/OLD');
  expect(screen.queryByText(/Kitchen|Archived/)).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Projects' }));
});
