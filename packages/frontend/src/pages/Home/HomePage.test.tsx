import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ADA, mockFetch, openApp, project, PROJECTS, server } from '../../testing/open-app.tsx';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const EMPTY = { data: { projects: [] } };
afterEach(() => {
  focusManager.setFocused(undefined);
});

test('leads to every project, in the order of the server', async () => {
  answerProjects(fetchMock, [project('Homelab', 'HOME'), project('Boulder', 'BLDR')]);
  openApp();
  expect(await screen.findByText('Loading projects…')).toBeDefined();
  await screen.findByText('Homelab');
  const links = screen.getAllByRole('listitem').map((item) => item.querySelector('a'));
  expect(links.map((link) => [link?.textContent, link?.getAttribute('href')])).toEqual([
    ['Homelab', '/projects/HOME'],
    ['Boulder', '/projects/BLDR'],
  ]);
  expect(screen.getByRole('status').textContent).toBe('');
});

test('says when the server is unreachable, and can try again', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  openApp();
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  const status = screen.getByRole('status');

  fetchMock.mockResolvedValueOnce(Response.json(EMPTY));
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  // The same element, so that a screen reader announces the change.
  expect(await screen.findByText('There are no projects yet')).toBe(status);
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
