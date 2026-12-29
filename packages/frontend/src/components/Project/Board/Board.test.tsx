import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test } from 'vitest';
import { issues, partOf, status, type FakeStatus } from '../../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');

beforeEach(() => {
  localStorage.clear();
});

const openBoard = async (statuses: FakeStatus[], projects = [BOULDER]) => {
  answerProjects(fetchMock, projects, statuses);
  openApp('/projects/BLDR');
  await screen.findByRole('region', { name: 'Board' });
};
const column = (name: string) => within(screen.getByRole('region', { name: new RegExp(`^${name}`) }));
const cardsOf = (name: string) => column(name).getAllByRole('listitem').map((card) => /BLDR-\d+/.exec(card.textContent)?.[0]);
const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const askedFor = (query: string) => fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === query).length;

test('has a column for every status, in their order, with the total and the issues', async () => {
  await openBoard([
    status('Backlog', 'NOT_STARTED', issues(4, 2, 3, 1)),
    status('Doing', 'ACTIVE'),
    status('Canceled', 'CANCELED', issues(5)),
  ]);
  const headings = screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent);
  expect(headings).toEqual(['Backlog 4', 'Doing 0', 'Canceled 1']);
  expect(cardsOf('Backlog')).toEqual(['BLDR-4', 'BLDR-2', 'BLDR-3']);
  expect(column('Doing').queryByRole('listitem')).toBeNull();
  expect(screen.queryByText('No issues yet')).toBeNull();
});

test('shows the priority, ID, title and assignee, and lets only active cards glow', async () => {
  const [first] = issues(1).map((issue) => ({ ...issue, priority: 'URGENT' as const, assignee: ADA }));
  await openBoard([
    status('To do', 'NOT_STARTED', issues(2)),
    status('Doing', 'ACTIVE', first && [first]),
    status('Done', 'DONE', issues(3)),
    status('Canceled', 'CANCELED', issues(4)),
  ]);
  const card = column('Doing').getByRole('listitem');
  expect(card.textContent).toBe('BLDR-1 Push 1AAssigned to Ada');
  within(card).getByRole('img', { name: 'Urgent' });
  expect(card.className).toContain('--color-status-blue');
  for (const name of ['To do', 'Done', 'Canceled']) {
    expect(column(name).getByRole('listitem').className).not.toContain('glow');
  }
  expect(screen.getByText('Push 2').className).not.toContain('text-muted');
  expect(screen.getByText('Push 3').className).toContain('text-muted');
  expect(screen.getByText('Push 4').className).toContain('line-through');
});

test('shows more issues of a column, and moves the focus to the first new one', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5));
  await openBoard([todo]);
  fetchMock.mockImplementation(() => Promise.resolve(Response.json({ data: { status: partOf(todo, '3') } })));
  const button = screen.getByRole('button', { name: 'Show more issues in To do' });
  button.focus();
  fireEvent.click(button);
  await waitFor(() => {
    expect(document.activeElement).toBe(column('To do').getAllByRole('listitem')[3]);
  });
  expect(cardsOf('To do')).toHaveLength(5);
  expect(screen.queryByRole('button', { name: /^Show more/ })).toBeNull();
});

test('switches to the list and back with the same issues, without asking for them again', async () => {
  await openBoard([status('To do', 'NOT_STARTED', issues(1))]);
  const isPressed = (name: string) => screen.getByRole('button', { name }).ariaPressed;
  expect([isPressed('List'), isPressed('Board')]).toEqual(['false', 'true']);
  press('List');
  screen.getByRole('list', { name: 'Statuses' });
  screen.getByText('Push 1');
  expect(screen.queryByRole('region', { name: 'Board' })).toBeNull();
  expect([isPressed('List'), isPressed('Board')]).toEqual(['true', 'false']);
  press('Board');
  screen.getByRole('region', { name: 'Board' });
  expect(window.location.pathname + window.location.search).toBe('/projects/BLDR');
  expect(askedFor('ProjectIssues')).toBe(1);
});

test('remembers the choice for each project', async () => {
  // jsdom doesn't have it.
  Element.prototype.scrollIntoView = () => undefined;
  const homelab = project('Homelab', 'LAB');
  await openBoard([], [BOULDER, homelab]);
  press('List');
  // Another project in the same tab keeps its own.
  press('Boulder, project menu');
  fireEvent.click(await screen.findByRole('option', { name: /^Homelab/ }));
  await screen.findByRole('button', { name: 'Homelab, project menu' });
  await screen.findByRole('region', { name: 'Board' });
  cleanup();
  answerProjects(fetchMock, [BOULDER, homelab]);
  openApp('/projects/BLDR');
  expect((await screen.findByRole('button', { name: 'List' })).ariaPressed).toBe('true');
});

test('shows the board if what the browser stored makes no sense', async () => {
  localStorage.setItem('sisyphus.project-view.BLDR', 'timeline');
  await openBoard([]);
});

test('keeps the columns of a project without issues, and says that there are none', async () => {
  await openBoard([status('To do', 'NOT_STARTED'), status('Done', 'DONE')]);
  screen.getByRole('heading', { name: 'To do 0' });
  screen.getByRole('heading', { name: 'Done 0' });
  screen.getByRole('heading', { name: 'No issues yet' });
});

test.each([
  ['board', 5],
  ['list', 6],
])('shows the shapes of the %s while it loads', async (view, shapes) => {
  localStorage.setItem('sisyphus.project-view.BLDR', view);
  answerProjects(fetchMock, [BOULDER]);
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) =>
    readQuery(init).name === 'ProjectIssues'
      ? new Promise(() => undefined)
      : (answer?.(url, init) ?? Promise.reject(new Error('No answer'))),
  );
  openApp('/projects/BLDR');
  await screen.findByRole('button', { name: 'Board' });
  const placeholder = document.querySelector('.animate-appear-late');
  const row = view === 'board' ? placeholder : placeholder?.firstElementChild;
  expect(row?.childElementCount).toBe(shapes);
});
