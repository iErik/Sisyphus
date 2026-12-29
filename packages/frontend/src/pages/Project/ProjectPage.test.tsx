import { fireEvent, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { mockFetch, openApp, project } from '../../testing/open-app.tsx';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');

test('shows the project of the address, and its menu in the top bar', async () => {
  answerProjects(fetchMock, [BOULDER]);
  openApp('/projects/BLDR');
  await screen.findByRole('heading', { name: 'Boulder' });
  expect(screen.getByRole('status').textContent).toBe('No issues yet');
  screen.getByRole('button', { name: 'Boulder, project menu' });
  expect(screen.queryByRole('link', { name: 'Sisyphus' })).toBeNull();
});

test('changes the prefix in the address to capitals, and keeps the rest', async () => {
  answerProjects(fetchMock, [BOULDER]);
  openApp('/projects/bldr?view=board#top');
  await screen.findByRole('heading', { name: 'Boulder' });
  const { pathname, search, hash } = window.location;
  expect(pathname + search + hash).toBe('/projects/BLDR?view=board#top');
});

test.each(['NONE', 'none'])('finds no page for the prefix %s', async (prefix) => {
  answerProjects(fetchMock, [BOULDER]);
  openApp(`/projects/${prefix}`);
  await screen.findByRole('heading', { name: 'Page not found' });
  screen.getByRole('link', { name: 'Sisyphus' });
});

test.each(['not-a-prefix', 'ß'])('asks nothing about %s, which no project can have', async (prefix) => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  openApp(`/projects/${prefix}`);
  await screen.findByRole('heading', { name: 'Page not found' });
  expect(fetchMock).not.toHaveBeenCalled();
});

test('says why the project can’t load, and can try again', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  openApp('/projects/BLDR');
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect(screen.queryByText('Page not found')).toBeNull();
  answerProjects(fetchMock, [BOULDER]);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { name: 'Boulder' });
});
