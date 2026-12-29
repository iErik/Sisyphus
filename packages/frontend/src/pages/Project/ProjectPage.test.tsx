import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { issues, status, type FakeStatus } from '../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery } from '../../testing/open-app.tsx';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');

beforeEach(() => {
  localStorage.clear();
});

test('shows the project of the address, and its menu in the top bar', async () => {
  answerProjects(fetchMock, [BOULDER]);
  openApp('/projects/BLDR');
  await screen.findByRole('heading', { name: 'Boulder' });
  await screen.findByRole('heading', { name: 'No issues yet' });
  screen.getByText('Create the first one, and it shows up here.');
  expect(screen.queryByRole('list')).toBeNull();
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
  await screen.findByRole('heading', { name: 'No issues yet' });
});

/** Opens Boulder with these statuses. */
async function openList(statuses: FakeStatus[]) {
  answerProjects(fetchMock, [BOULDER], statuses);
  openApp('/projects/BLDR');
  await screen.findByRole('list', { name: 'Statuses' });
}
const headings = () => screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent);
const group = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}`) });
const rowsOf = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((row) => /BLDR-\d+/.exec(row.textContent)?.[0]);
const ids = (...numbers: number[]) => issues(...numbers).map(({ id }) => id);

test('groups the issues by what comes next, below a tile for every status', async () => {
  await openList([
    status('Backlog', 'NOT_STARTED', issues(1)),
    status('To do', 'NOT_STARTED', issues(2, 3)),
    status('Doing', 'ACTIVE', issues(4)),
    status('In review', 'ACTIVE'),
    status('Waiting', 'ACTIVE', issues(8)),
    status('Done', 'DONE', issues(5)),
    status('Released', 'DONE', issues(9)),
    status('Canceled', 'CANCELED', issues(6, 7)),
  ]);
  const tiles = within(screen.getByRole('list', { name: 'Statuses' })).getAllByRole('listitem');
  expect(tiles.map(({ textContent }) => textContent)).toEqual(
    ['Backlog 1', 'To do 2', 'Doing 1', 'In review 0', 'Waiting 1', 'Done 1', 'Released 1', 'Canceled 2'],
  );
  const closed = ['Done Show 1 issue', 'Released Show 1 issue', 'Canceled Show 2 issues'];
  expect(headings()).toEqual(['Doing ', 'Waiting ', 'To do ', 'Backlog ', ...closed]);
  expect(rowsOf('To do')).toEqual(ids(2, 3));
});

test('shows the priority, ID, title and assignee of an issue, and crosses out canceled ones', async () => {
  const [first, second] = [issues(1), issues(2)].map(([issue]) => ({ ...issue, priority: 'URGENT', assignee: ADA }));
  await openList([
    status('To do', 'NOT_STARTED', [first] as FakeStatus['issues']),
    status('Done', 'DONE', issues(3)),
    status('Canceled', 'CANCELED', [second] as FakeStatus['issues']),
  ]);
  const row = within(screen.getByRole('list', { name: 'To do' })).getByRole('listitem');
  within(row).getByRole('img', { name: 'Urgent' });
  within(row).getByText('Assigned to Ada');
  expect(within(row).getByText('Push 1').className).not.toContain('line-through');
  expect(within(row).getByText('Push 1').className).not.toContain('text-muted');
  fireEvent.click(group('Done'));
  expect(screen.getByText('Push 3').className).toContain('text-muted');
  fireEvent.click(group('Canceled'));
  expect(screen.getByText('Push 2').className).toContain('line-through');
});

test('remembers which groups are collapsed, for each project', async () => {
  const statuses = [status('To do', 'NOT_STARTED', issues(1)), status('Done', 'DONE', issues(2))];
  await openList(statuses);
  fireEvent.click(group('To do'));
  fireEvent.click(group('Done'));
  expect([group('To do').ariaExpanded, group('Done').ariaExpanded]).toEqual(['false', 'true']);
  expect(screen.queryByText('Push 1')).toBeNull();
  cleanup();
  await openList(statuses);
  expect([group('To do').ariaExpanded, group('Done').ariaExpanded]).toEqual(['false', 'true']);
  cleanup();
  answerProjects(fetchMock, [project('Homelab', 'LAB')], statuses);
  openApp('/projects/LAB');
  expect((await screen.findByRole('button', { name: 'To do' })).ariaExpanded).toBe('true');
});

test.each(['no JSON', 'null', '{"To do":"yes"}'])('ignores %s in the browser’s storage', async (stored) => {
  localStorage.setItem('sisyphus.collapsed-groups.BLDR', stored);
  await openList([status('To do', 'NOT_STARTED', issues(1))]);
  expect(group('To do').ariaExpanded).toBe('true');
});

test('collapses groups also when the browser stores nothing', async () => {
  const refuse = () => {
    throw new DOMException('Refused', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, clear: () => undefined });
  await openList([status('To do', 'NOT_STARTED', issues(1))]);
  fireEvent.click(group('To do'));
  expect(group('To do').ariaExpanded).toBe('false');
});

test('keeps what another tab collapsed when this one changes another group', async () => {
  const statuses = [status('To do', 'NOT_STARTED', issues(1)), status('Doing', 'ACTIVE', issues(2))];
  await openList(statuses);
  fireEvent.click(group('To do'));
  localStorage.setItem('sisyphus.collapsed-groups.BLDR', JSON.stringify({ 'To do': false }));
  fireEvent.click(group('Doing'));
  expect(group('To do').ariaExpanded).toBe('false');
  cleanup();
  await openList(statuses);
  expect([group('To do').ariaExpanded, group('Doing').ariaExpanded]).toEqual(['true', 'false']);
});

test('says that a slow list is loading, and shows its shapes until then', async () => {
  const late = Promise.withResolvers<undefined>();
  answerProjects(fetchMock, [BOULDER], [status('To do', 'NOT_STARTED', issues(1))]);
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url, init) => {
    if (readQuery(init).name === 'ProjectIssues') await late.promise;
    return (await answer?.(url, init)) ?? Response.error();
  });
  openApp('/projects/BLDR');
  await screen.findByRole('heading', { name: 'Boulder' });
  expect(screen.getByRole('status').textContent).toBe('Loading the issues…');
  // They appear after a while, so that a fast answer doesn't make the page flicker.
  expect(document.querySelectorAll('[aria-hidden="true"].animate-appear-late')).toHaveLength(1);
  late.resolve(undefined);
  await screen.findByText('Push 1');
  expect(screen.getByRole('status').textContent).toBe('');
  expect(document.querySelector('.animate-appear-late')).toBeNull();
});

test('tries again when the project fails that the menu already knows', async () => {
  answerProjects(fetchMock, [BOULDER], [status('To do', 'NOT_STARTED', issues(1))]);
  const answer = fetchMock.getMockImplementation();
  let isBroken = true;
  fetchMock.mockImplementation(async (url, init) => {
    if (readQuery(init).name === 'Project' && isBroken) throw new TypeError('Failed to fetch');
    return (await answer?.(url, init)) ?? Response.error();
  });
  openApp('/');
  fireEvent.click(await screen.findByRole('link', { name: /^Boulder/ }));
  await screen.findByRole('alert');
  isBroken = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Push 1');
  expect(screen.queryByRole('alert')).toBeNull();
});
