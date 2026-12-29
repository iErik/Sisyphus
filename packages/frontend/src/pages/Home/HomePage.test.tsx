import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ADA, mockFetch, openApp, project, PROJECTS, server } from '../../testing/open-app.tsx';
import '../../testing/dialogs.ts';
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
  expect(dialog.isConnected).toBe(true);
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
  await screen.findByRole('heading', { name: 'No projects yet' });
  screen.getByText(/^Only admins can create projects/);
  expect(screen.queryByRole('button', { name: /project|Invite/ })).toBeNull();
});
