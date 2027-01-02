import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { issues, partOf, status, type FakeStatus } from '../../testing/issues.ts';
import { mockIntersectionObserver } from '../../testing/intersection-observer.ts';
import { ADA, answerMoreIssues, mockFetch, openApp, project, readQuery, refusal } from '../../testing/open-app.tsx';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');
const scrollIntoView = vi.fn();
let intersection: ReturnType<typeof mockIntersectionObserver>;

beforeEach(() => {
  localStorage.clear();
  // jsdom has no layout.
  Element.prototype.scrollIntoView = scrollIntoView;
  scrollIntoView.mockReset();
  intersection = mockIntersectionObserver();
  // Most of these tests are about the list. The board has its own.
  for (const id of ['BLDR', 'LAB']) localStorage.setItem(`sisyphus.project-view.${id}`, 'list');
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

test('says that the project is archived, and still shows its issues', async () => {
  answerProjects(fetchMock, [{ ...BOULDER, archivedAt: '2027-01-31T12:00:00.000Z' }]);
  openApp('/projects/BLDR');
  await screen.findByText('This project is archived.');
  screen.getByRole('button', { name: 'Restore' });
  await screen.findByRole('heading', { name: 'No issues yet' });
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
  screen.getByRole('heading', { name: 'This page isn’t loaded yet' });
  expect(screen.queryByText('Page not found')).toBeNull();
  answerProjects(fetchMock, [BOULDER]);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByRole('heading', { name: 'Boulder' });
  await screen.findByRole('heading', { name: 'No issues yet' });
  expect(screen.queryByText('This page isn’t loaded yet')).toBeNull();
});

const retryName = (name = 'To do') => `Try again loading more issues in ${name}`;
const loadMore = (name = 'To do') => { intersection.show(group(name).closest('section') as Element); };
/** Lets the render after a load finish, so that the end is watched again. */
const waitForLoadToFinish = async (name = 'To do') => waitFor(() => { expect(screen.queryByText(`Loading more issues in ${name}…`)).toBeNull(); });

/** Opens Boulder with these statuses. The next requests for more issues get these answers first. */
async function openList(statuses: FakeStatus[], answers: (object | Promise<object>)[] = []) {
  answerProjects(fetchMock, [BOULDER], statuses);
  const answerRest = fetchMock.getMockImplementation();
  const asked: unknown[] = [];
  fetchMock.mockImplementation(async (url, init) => {
    const { name, variables } = readQuery(init);
    if (name !== 'MoreIssues') return (await answerRest?.(url, init)) ?? Response.error();
    const { status: id, after } = variables as { status: string; after: string | null };
    asked.push(after);
    const [found] = statuses.filter((one) => one.id === id);
    return Response.json((await answers.shift()) ?? (found && { data: { status: partOf(found, after) } }));
  });
  openApp('/projects/BLDR');
  await screen.findByRole('list', { name: 'Statuses' });
  return { asked };
}
const headings = () => screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent);
const group = (name: string) =>
  within(screen.getByRole('heading', { level: 2, name: new RegExp(`^${name}`) })).getByRole('button');
const tile = (name: string) => within(screen.getByRole('list', { name: 'Statuses' })).getByRole('button', { name });
const rowsOf = (name: string) =>
  within(screen.getByRole('list', { name }))
    .getAllByRole('listitem')
    .map((row) => /BLDR-\d+/.exec(row.textContent)?.[0]);
const ids = (...numbers: number[]) => issues(...numbers).map(({ id }) => id);
/** Makes the page refresh what it shows, as coming back to the window does. */
const refresh = () => window.dispatchEvent(new Event('visibilitychange'));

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

test('leads from a tile to the heading of its group, which it opens and keeps open', async () => {
  const statuses = [status('To do', 'NOT_STARTED', issues(1)), status('Doing', 'ACTIVE'), status('Done', 'DONE', issues(2))];
  await openList(statuses);
  fireEvent.click(tile('Done 1'));
  expect(group('Done').ariaExpanded).toBe('true');
  expect(document.activeElement).toBe(group('Done'));
  expect(scrollIntoView.mock.contexts[0]).toBe(group('Done').closest('section'));
  // It never closes one.
  fireEvent.click(tile('Done 1'));
  fireEvent.click(tile('To do 1'));
  expect([group('To do').ariaExpanded, group('Done').ariaExpanded]).toEqual(['true', 'true']);
  expect(document.activeElement).toBe(group('To do'));
  cleanup();
  await openList(statuses);
  expect(group('Done').ariaExpanded).toBe('true');
});

test('shows a status without issues as plain text, which leads nowhere', async () => {
  await openList([status('To do', 'NOT_STARTED', issues(1)), status('Doing', 'ACTIVE')]);
  const tiles = within(screen.getByRole('list', { name: 'Statuses' }));
  expect(tiles.getAllByRole('button').map(({ textContent }) => textContent)).toEqual(['To do 1']);
  expect(tiles.getByText('Doing').closest('[tabindex], [role], button, a')).toBeNull();
});

test('keeps the heading in view when its group collapses, and stays where it is when it opens', async () => {
  await openList([status('To do', 'NOT_STARTED', issues(1))]);
  fireEvent.click(group('To do'));
  expect(scrollIntoView.mock.contexts).toEqual([group('To do').closest('section')]);
  fireEvent.click(group('To do'));
  expect(scrollIntoView).toHaveBeenCalledOnce();
});

test.each(['no JSON', 'null', '{"To do":"yes"}'])('ignores %s in the browser’s storage', async (stored) => {
  localStorage.setItem('sisyphus.collapsed-groups.BLDR', stored);
  await openList([status('To do', 'NOT_STARTED', issues(1))]);
  expect(group('To do').ariaExpanded).toBe('true');
});

test('switches to the list and collapses groups also when the browser stores nothing', async () => {
  const refuse = () => {
    throw new DOMException('Refused', 'SecurityError');
  };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse, clear: () => undefined });
  answerProjects(fetchMock, [BOULDER], [status('To do', 'NOT_STARTED', issues(1))]);
  openApp('/projects/BLDR');
  fireEvent.click(await screen.findByRole('button', { name: 'List' }));
  fireEvent.click(group('To do'));
  expect(group('To do').ariaExpanded).toBe('false');
});

test('shows more issues as the end comes into view, until there are no others', async () => {
  const { asked } = await openList([status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7))]);
  expect(rowsOf('To do')).toEqual(ids(1, 2, 3));
  fireEvent.click(group('To do'));
  fireEvent.click(group('To do'));
  loadMore();
  await screen.findByText('Push 6');
  expect(rowsOf('To do')).toEqual(ids(1, 2, 3, 4, 5, 6));
  expect(document.activeElement).toBe(document.body);
  await waitForLoadToFinish();
  loadMore();
  await screen.findByText('Push 7');
  expect(rowsOf('To do')).toEqual(ids(1, 2, 3, 4, 5, 6, 7));
  await waitForLoadToFinish();
  expect(asked).toEqual(['3', '6']);
});

test('keeps a status live region and announces loading more issues', async () => {
  const late = Promise.withResolvers<object>(), todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7));
  await openList([todo], [late.promise]);
  const live = () => within(group('To do').closest('section') as HTMLElement).getByRole('status').textContent;
  expect(live()).toBe('');
  loadMore();
  expect(live()).toBe('Loading more issues in To do…');
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  await waitForLoadToFinish();
  expect(live()).toBe('');
});

test('hides the stale error while retrying, asks once, and keeps focus on another failure', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4)), failed = Promise.withResolvers<object>();
  const { asked } = await openList([todo], [refusal('INTERNAL_SERVER_ERROR'), failed.promise]);
  loadMore(); await screen.findByRole('alert');
  const button = screen.getByRole('button', { name: retryName() });
  button.focus(); fireEvent.click(button); fireEvent.click(button);
  await waitFor(() => { expect(asked).toHaveLength(2); expect(screen.queryByRole('alert')).toBeNull(); });
  failed.resolve(refusal('INTERNAL_SERVER_ERROR'));
  await waitFor(() => { expect(button.getAttribute('aria-disabled')).toBe('false'); expect(screen.getByRole('alert').textContent).toContain('Refused'); });
  expect(document.activeElement).toBe(button);
});

test('does not move focus to the heading when a group collapses during a retry', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4)), retried = Promise.withResolvers<object>();
  await openList([todo], [refusal('INTERNAL_SERVER_ERROR'), retried.promise]);
  loadMore(); await screen.findByRole('alert');
  const button = screen.getByRole('button', { name: retryName() });
  button.focus(); fireEvent.click(button); fireEvent.click(group('To do'));
  retried.resolve({ data: { status: partOf(todo, '3') } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(group('To do'));
  expect(rowsOf('To do')).toEqual(ids(1, 2, 3, 4));
});

test('shares loading between the board and the list', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4)), late = Promise.withResolvers<object>();
  const { asked } = await openList([todo], [late.promise]);
  loadMore();
  fireEvent.click(screen.getByRole('button', { name: 'Board' }));
  await screen.findByRole('region', { name: 'Board' });
  await screen.findByText('Loading more issues in To do…');
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  expect(asked).toHaveLength(1);
});

test('does not start loading more just because someone opens an issue', async () => {
  const { asked } = await openList([status('To do', 'NOT_STARTED', issues(1, 2, 3, 4))]);
  intersection.markVisible(group('To do').closest('section') as Element);
  fireEvent.click(screen.getByRole('link', { name: /BLDR-1/ }));
  await screen.findByRole('region', { name: 'Issue BLDR-1' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked).toEqual([]);
});

const openTwoProjects = async (todo: FakeStatus, answers: (object | Promise<object>)[]) => {
  answerProjects(fetchMock, [BOULDER, project('Homelab', 'LAB')], [todo]);
  answerMoreIssues(fetchMock, answers);
  openApp('/projects/BLDR'); await screen.findByRole('list', { name: 'Statuses' });
};

test('forgets loading errors when someone visits another project and comes back', async () => {
  await openTwoProjects(status('To do', 'NOT_STARTED', issues(1, 2, 3, 4)), [refusal('INTERNAL_SERVER_ERROR')]);
  loadMore(); await screen.findByRole('alert');
  goTo('/projects/LAB'); await screen.findByRole('heading', { name: 'Homelab' });
  goTo('/projects/BLDR'); await screen.findByRole('list', { name: 'Statuses' });
  expect(screen.queryByRole('alert')).toBeNull();
});

test('restores a mid-batch load across project switches and re-arms the end', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7)), late = Promise.withResolvers<object>();
  await openTwoProjects(todo, [late.promise, { data: { status: partOf(todo, '6') } }]);
  loadMore(); await screen.findByText('Loading more issues in To do…');
  goTo('/projects/LAB'); await screen.findByRole('heading', { name: 'Homelab' });
  goTo('/projects/BLDR'); await screen.findByRole('list', { name: 'Statuses' });
  expect(screen.getByText('Loading more issues in To do…')).toBeTruthy();
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 6');
  await waitForLoadToFinish();
  loadMore(); await screen.findByText('Push 7');
});

test('says why more issues can’t load, keeps the others, and can try again', async () => {
  await openList([status('To do', 'NOT_STARTED', issues(1, 2, 3, 4))], [refusal('INTERNAL_SERVER_ERROR')]);
  loadMore();
  await screen.findByRole('alert');
  expect(rowsOf('To do')).toEqual(ids(1, 2, 3));
  fireEvent.click(screen.getByRole('button', { name: retryName() }));
  await screen.findByText('Push 4');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(document.activeElement?.textContent).toContain('Push 4');
});

test('starts over when the order changed, so that no issue is missing or there twice', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const { asked } = await openList([todo], [refusal('ORDER_CHANGED')]);
  todo.issues = issues(4, 1, 2, 3);
  loadMore();
  await waitFor(() => { expect(rowsOf('To do')).toEqual(ids(4, 1, 2, 3)); });
  expect(asked).toEqual(['3', null, '3']);
});

test('gives up when the order keeps changing', async () => {
  const first = { data: { status: partOf(status('To do', 'NOT_STARTED', issues(1, 2, 3, 4))) } };
  const changed = refusal('ORDER_CHANGED');
  const { asked } = await openList(
    [status('To do', 'NOT_STARTED', issues(1, 2, 3, 4))],
    [changed, first, changed, first, changed],
  );
  loadMore();
  await screen.findByRole('alert');
  expect(asked).toHaveLength(5);
});

test('keeps a group as long as it was when the page refreshes', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7));
  await openList([todo]);
  loadMore();
  await screen.findByText('Push 6');
  todo.issues = issues(8, 1, 2, 3, 4, 5, 6, 7);
  refresh();
  await waitFor(() => { expect(rowsOf('To do')).toEqual(ids(8, 1, 2, 3, 4, 5)); });
});

test('keeps the new issues when a refresh that started earlier answers later', async () => {
  const late = Promise.withResolvers<object>();
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7));
  const answers: (object | Promise<object>)[] = [];
  const { asked } = await openList([todo], answers);
  loadMore();
  await screen.findByText('Push 6');
  answers.push(late.promise);
  refresh();
  await waitFor(() => { expect(asked).toHaveLength(2); });
  loadMore();
  await screen.findByText('Push 7');
  late.resolve({ data: { status: partOf(todo, '3') } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(rowsOf('To do')).toHaveLength(7);
});

test('leaves the focus where someone moved it while more issues load', async () => {
  const late = Promise.withResolvers<object>();
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7));
  await openList([todo], [late.promise]);
  loadMore();
  group('To do').focus();
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  await waitForLoadToFinish();
  expect(document.activeElement).toBe(group('To do'));
});

test('moves the focus to the heading when a retry finds no others, and never later', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const answers = [refusal('INTERNAL_SERVER_ERROR')];
  await openList([todo], answers);
  loadMore();
  await screen.findByRole('alert');
  todo.issues = issues(1, 2);
  answers.push(refusal('ORDER_CHANGED'));
  const button = screen.getByRole('button', { name: retryName() });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => { expect(document.activeElement).toBe(group('To do')); });
  expect(rowsOf('To do')).toEqual(ids(1, 2));
  group('To do').blur();
  todo.issues = issues(1, 2, 3, 4);
  refresh();
  await screen.findByText('Push 3');
  expect(document.activeElement).toBe(document.body);
});

test('leaves the focus alone if someone collapsed the group while more issues load', async () => {
  const late = Promise.withResolvers<object>();
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  await openList([todo], [late.promise]);
  loadMore();
  fireEvent.click(group('To do'));
  late.resolve({ data: { status: partOf(todo, '3') } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(group('To do'));
  screen.getByText('Push 4');
  expect(document.activeElement).toBe(document.body);
});

test('forgets the error once a refresh leaves no others', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  await openList([todo], [refusal('INTERNAL_SERVER_ERROR')]);
  loadMore();
  await screen.findByRole('alert');
  todo.issues = issues(1, 2);
  refresh();
  await waitFor(() => { expect(screen.queryByRole('button', { name: retryName() })).toBeNull(); });
  expect(screen.queryByRole('alert')).toBeNull();
  // Not even once there are others again.
  todo.issues = issues(1, 2, 3, 4, 5);
  refresh();
  await screen.findByText('Push 3');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('keeps what a refresh changed while more issues load', async () => {
  const late = Promise.withResolvers<object>();
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  await openList([todo], [late.promise]);
  loadMore();
  const [first, ...others] = todo.issues;
  if (first) todo.issues = [{ ...first, title: 'Renamed' }, ...others];
  refresh();
  await screen.findByText('Renamed');
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  expect(screen.queryByText('Push 1')).toBeNull();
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
  screen.getByRole('group', { name: 'View' });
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

test('keeps what is loaded while the server is away, and catches up once it’s back', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1));
  await openList([todo]);
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  refresh();
  const alert = await screen.findByRole('alert');
  expect(rowsOf('To do')).toEqual(ids(1));
  expect(screen.queryByText('This page isn’t loaded yet')).toBeNull();

  // The strip stays while the page tries again, so that nothing flickers or is announced again.
  const late = Promise.withResolvers<Response>();
  fetchMock.mockReturnValue(late.promise);
  await screen.findByText(/^Next try in/);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Trying again…');
  expect(screen.getByRole('alert')).toBe(alert);
  late.reject(new TypeError('Failed to fetch'));
  await screen.findByText(/^Next try in/);
  expect(screen.getByRole('alert')).toBe(alert);

  todo.issues = issues(2, 1);
  if (answer) fetchMock.mockImplementation(answer);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Push 2');
  expect(screen.queryByRole('alert')).toBeNull();
});

test('keeps the strip while a page tries again that never loaded', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  openApp('/projects/BLDR');
  const alert = await screen.findByRole('alert');
  await screen.findByText(/^Next try in/);
  const late = Promise.withResolvers<Response>();
  fetchMock.mockImplementation(async () => (await late.promise).clone());
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Trying again…');
  expect(screen.getByRole('alert')).toBe(alert);
  screen.getByRole('heading', { name: 'This page isn’t loaded yet' });
  expect(document.querySelector('.animate-appear-late')).toBeNull();
  late.resolve(Response.json(refusal('INTERNAL_SERVER_ERROR')));
  // The server answers again, so its own error takes the place of the strip.
  await screen.findByText('Refused');
  expect(screen.queryByText('This page isn’t loaded yet')).toBeNull();
});

test('moves between the issues with the keyboard, past collapsed groups', async () => {
  await openList([
    status('To do', 'NOT_STARTED', issues(1, 2)),
    status('Doing', 'ACTIVE', issues(3)),
    status('Done', 'DONE', issues(4)),
    status('Canceled', 'CANCELED', issues(5)),
  ]);
  fireEvent.click(group('Canceled'));
  const seen = ['j', 'j', 'ArrowDown', 'ArrowDown', 'k'].map((key) => {
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
    return /BLDR-\d+/.exec(document.activeElement?.textContent ?? '')?.[0];
  });
  expect(seen).toEqual(ids(3, 1, 2, 5, 2));
});

test('loads more with J or Down on the last loaded issue before the next group', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const backlog = status('Backlog', 'NOT_STARTED', issues(9));
  const late = Promise.withResolvers<object>();
  const { asked } = await openList([todo, backlog], [late.promise]);
  const last = within(screen.getByRole('list', { name: 'To do' })).getByRole('link', { name: /BLDR-3/ });
  last.focus();
  expect(fireEvent.keyDown(last, { key: 'j' })).toBe(false);
  fireEvent.keyDown(last, { key: 'ArrowDown' });
  await waitFor(() => { expect(asked).toHaveLength(1); });
  expect(document.activeElement).toBe(last);
  late.resolve({ data: { status: partOf(todo, '3') } });
  const firstNew = await screen.findByRole('link', { name: /BLDR-4/ });
  await waitFor(() => { expect(document.activeElement).toBe(firstNew); });
  expect(asked).toEqual(['3']);
});

test('does not take the focus when it moved while a keyboard load was on its way', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const late = Promise.withResolvers<object>();
  const { asked } = await openList([todo], [late.promise]);
  const last = within(screen.getByRole('list', { name: 'To do' })).getByRole('link', { name: /BLDR-3/ });
  last.focus();
  fireEvent.keyDown(last, { key: 'j' });
  await waitFor(() => { expect(asked).toHaveLength(1); });
  const heading = group('To do');
  heading.focus();
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  await waitForLoadToFinish();
  expect(document.activeElement).toBe(heading);
});

test('keeps the focus when a keyboard load fails, and does not retry the error', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const { asked } = await openList([todo], [refusal('INTERNAL_SERVER_ERROR')]);
  const last = within(screen.getByRole('list', { name: 'To do' })).getByRole('link', { name: /BLDR-3/ });
  last.focus();
  fireEvent.keyDown(last, { key: 'j' });
  await screen.findByRole('alert');
  expect(document.activeElement).toBe(last);
  expect(asked).toEqual(['3']);
  fireEvent.keyDown(last, { key: 'j' });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(asked).toEqual(['3']);
  expect(document.activeElement).toBe(last);
});

test('loads more with Down at the end of a board column, and stays in the column', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  const doing = status('Doing', 'ACTIVE', issues(9));
  await openBoard([todo, doing]);
  answerMoreIssues(fetchMock, [{ data: { status: partOf(todo, '3') } }]);
  const board = screen.getByRole('region', { name: 'Board' });
  const last = within(board).getByRole('link', { name: /BLDR-3/ });
  last.focus();
  expect(fireEvent.keyDown(last, { key: 'j' })).toBe(false);
  const firstNew = await within(board).findByRole('link', { name: /BLDR-4/ });
  await waitFor(() => { expect(document.activeElement).toBe(firstNew); });
});

test('keeps the strip when someone opens another project, until the server answers', async () => {
  const other = project('Homelab', 'LAB');
  answerProjects(fetchMock, [BOULDER, other], [status('To do', 'NOT_STARTED', issues(1))]);
  const answer = fetchMock.getMockImplementation();
  openApp('/projects/BLDR');
  await screen.findByText('Push 1');
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  refresh();
  const alert = await screen.findByRole('alert');
  const back = Promise.withResolvers<undefined>();
  fetchMock.mockImplementation(async (url, init) => {
    await back.promise;
    return (await answer?.(url, init)) ?? Response.error();
  });
  Element.prototype.scrollIntoView = () => undefined;
  fireEvent.click(screen.getByRole('button', { name: 'Boulder, project menu' }));
  fireEvent.click(await screen.findByRole('option', { name: /^Homelab/ }));
  await screen.findByRole('heading', { name: 'This page isn’t loaded yet' });
  expect(screen.getByRole('alert')).toBe(alert);
  back.resolve(undefined);
  await screen.findByText('Push 1');
  expect(screen.queryByRole('alert')).toBeNull();
});

const VIEW = 'sisyphus.project-view.BLDR';
const openBoard = async (statuses: FakeStatus[], projects = [BOULDER]) => {
  // No other value than the list's changes what comes first.
  localStorage.setItem(VIEW, 'timeline');
  localStorage.removeItem('sisyphus.project-view.LAB');
  answerProjects(fetchMock, projects, statuses);
  openApp('/projects/BLDR');
  await screen.findByRole('region', { name: 'Board' });
};
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const goTo = (path: string) => {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

test('switches to the list and back with the same issues, without asking for them again', async () => {
  await openBoard([status('To do', 'NOT_STARTED', issues(3, 1, 2)), status('Doing', 'ACTIVE', issues(5, 4))]);
  const shownIds = () => document.body.textContent.match(/BLDR-\d/g);
  expect(shownIds()).toEqual(['BLDR-3', 'BLDR-1', 'BLDR-2', 'BLDR-5', 'BLDR-4']);
  const isPressed = (name: string) => screen.getByRole('button', { name }).ariaPressed;
  expect([isPressed('List'), isPressed('Board')]).toEqual(['false', 'true']);
  press('List');
  screen.getByRole('list', { name: 'Statuses' });
  // The list starts with the active ones. Within a status, the order is the same.
  expect(shownIds()).toEqual(['BLDR-5', 'BLDR-4', 'BLDR-3', 'BLDR-1', 'BLDR-2']);
  expect(screen.queryByRole('region', { name: 'Board' })).toBeNull();
  expect([isPressed('List'), isPressed('Board')]).toEqual(['true', 'false']);
  press('Board');
  screen.getByRole('region', { name: 'Board' });
  expect(window.location.pathname + window.location.search).toBe('/projects/BLDR');
  const asked = fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'ProjectIssues');
  expect(asked).toHaveLength(1);
});

test('remembers the choice for each project', async () => {
  const homelab = project('Homelab', 'LAB');
  await openBoard([], [BOULDER, homelab]);
  press('List');
  // Another project in the same tab keeps its own.
  goTo('/projects/LAB');
  await screen.findByRole('button', { name: 'Homelab, project menu' });
  await screen.findByRole('region', { name: 'Board' });
  cleanup();
  answerProjects(fetchMock, [BOULDER, homelab]);
  openApp('/projects/BLDR');
  expect((await screen.findByRole('button', { name: 'List' })).ariaPressed).toBe('true');
});

test.each([
  ['board', 5],
  ['list', 6],
])('shows the shapes of the %s before the server says anything', async (view, shapes) => {
  localStorage.setItem(VIEW, view);
  fetchMock.mockReturnValue(new Promise(() => undefined));
  openApp('/projects/BLDR');
  await screen.findByText('Loading the issues…');
  const placeholder = document.querySelector('.animate-appear-late');
  expect((view === 'board' ? placeholder : placeholder?.firstElementChild)?.childElementCount).toBe(shapes);
});

test('follows what another tab chose only when the project opens again', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1));
  await openBoard([todo], [BOULDER, project('Homelab', 'LAB')]);
  localStorage.setItem(VIEW, 'list');
  todo.issues = issues(1, 2);
  refresh();
  await screen.findByText('Push 2');
  screen.getByRole('region', { name: 'Board' });
  goTo('/projects/LAB');
  await screen.findByRole('button', { name: 'Homelab, project menu' });
  goTo('/projects/BLDR');
  await screen.findByRole('list', { name: 'Statuses' });
});

test.each([
  ['the server can’t be reached', () => Promise.reject(new TypeError('Failed to fetch')), 'This page isn’t loaded yet'],
  ['the server fails', () => Promise.resolve(Response.json({ errors: [{ message: 'Refused' }] })), 'Refused'],
])('has no switch if %s, because there is nothing to switch', async (_, fail, message) => {
  answerProjects(fetchMock, [BOULDER]);
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) =>
    readQuery(init).name === 'ProjectIssues' ? fail() : (answer?.(url, init) ?? fail()),
  );
  openApp('/projects/BLDR');
  await screen.findByRole('button', { name: 'Boulder, project menu' });
  await screen.findByText(message);
  expect(screen.queryByRole('group', { name: 'View' })).toBeNull();
});
