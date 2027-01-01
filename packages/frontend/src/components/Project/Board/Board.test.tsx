import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { issues, partOf, status, type FakeStatus } from '../../../testing/issues.ts';
import { endOfStatus, mockIntersectionObserver } from '../../../testing/intersection-observer.ts';
import { ADA, mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const BOULDER = project('Boulder', 'BLDR');
let intersection: ReturnType<typeof mockIntersectionObserver>;

beforeEach(() => {
  // jsdom can't scroll.
  Element.prototype.scrollIntoView = () => undefined;
  localStorage.clear();
  intersection = mockIntersectionObserver();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const openBoard = async (statuses: FakeStatus[], path = '/projects/BLDR') => {
  answerProjects(fetchMock, [BOULDER], statuses);
  openApp(path);
  await screen.findByRole('region', { name: 'Board' });
};
const column = (name: string) => within(screen.getByRole('region', { name: new RegExp(`^${name}`) }));
const cardsOf = (name: string) => column(name).getAllByRole('listitem').map((card) => /BLDR-\d+/.exec(card.textContent)?.[0]);
const cardLink = (name: string, index = 0) => {
  const item = column(name).getAllByRole('listitem')[index];
  if (!item) throw new Error('No card');
  return within(item).getByRole('link');
};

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
  const link = within(card).getByRole('link');
  expect(card.textContent).toBe('BLDR-1 Push 1AAssigned to Ada');
  within(card).getByRole('img', { name: 'Urgent' });
  expect(link.className).toContain('--color-status-bright-blue');
  expect(link.getAttribute('data-active')).toBe('true');
  for (const name of ['To do', 'Done', 'Canceled']) {
    expect(cardLink(name).getAttribute('data-active')).toBeNull();
  }
  expect(screen.getByText('Push 2').className).not.toContain('text-muted');
  expect(screen.getByText('Push 3').className).toContain('text-muted');
  expect(screen.getByText('Push 4').className).toContain('line-through');
});

const refusal = (code: string) => ({ errors: [{ message: 'Refused', extensions: { code } }] });
const loadMore = (name = 'To do') => {
  intersection.show(endOfStatus(name));
};

test('opens a card in the panel when it is clicked', async () => {
  await openBoard([status('To do', 'NOT_STARTED', issues(1, 2))]);
  fireEvent.click(cardLink('To do'));
  const panel = await screen.findByRole('region', { name: 'Issue BLDR-1' });
  within(panel).getByRole('heading', { name: 'Push 1' });
  expect(window.location.pathname + window.location.search).toBe('/projects/BLDR/issue/BLDR-1');
});

test('keeps the columns of a project without issues, and says that there are none', async () => {
  await openBoard([status('To do', 'NOT_STARTED'), status('Done', 'DONE')]);
  screen.getByRole('heading', { name: 'To do 0' });
  screen.getByRole('heading', { name: 'Done 0' });
  screen.getByRole('heading', { name: 'No issues yet' });
});

test('moves the focus to the column when a retry finds all its issues are gone', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  await openBoard([todo]);
  const empty = { data: { status: partOf(status('To do', 'NOT_STARTED')) } };
  const answer = fetchMock.getMockImplementation();
  let calls = 0;
  fetchMock.mockImplementation((url, init) => {
    if (readQuery(init).name !== 'MoreIssues') {
      return answer?.(url, init) ?? Promise.reject(new Error('Unexpected request'));
    }
    calls += 1;
    if (calls === 1) return Promise.resolve(Response.json(refusal('INTERNAL_SERVER_ERROR')));
    if (calls === 2) return Promise.resolve(Response.json(refusal('ORDER_CHANGED')));
    return Promise.resolve(Response.json(empty));
  });
  loadMore();
  await screen.findByRole('alert');
  const button = screen.getByRole('button', { name: 'Try again loading more issues in To do' });
  button.focus();
  fireEvent.click(button);
  await screen.findByRole('heading', { name: 'To do 0' });
  await waitFor(() => {
    expect(document.activeElement).toBe(column('To do').getByRole('group'));
  });
});

test('keeps an open card in view when more issues load after the panel opened', async () => {
  const done = status('Done', 'DONE', issues(1, 2, 3, 4));
  await openBoard([done], '/projects/BLDR/issue/BLDR-4');
  const board = screen.getByRole('region', { name: 'Board' });
  expect(screen.queryByRole('link', { name: /BLDR-4/ })).toBeNull();
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) => {
    if (readQuery(init).name === 'MoreIssues') return Promise.resolve(Response.json({ data: { status: partOf(done, '3') } }));
    return answer?.(url, init) ?? Promise.reject(new Error('Unexpected request'));
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === board) return new DOMRect(0, 0, 400, 400);
    if (this.id === 'BLDR-4') return new DOMRect(350, 0, 100, 100);
    return new DOMRect();
  });
  loadMore('Done');
  await screen.findByRole('link', { name: /BLDR-4/ });
  // 40px for the faded edge and 4px for the outline.
  expect(board.scrollLeft).toBe(94);
});

test.each(['?expanded=true', '?a=b'])('keeps the open card active with %s', async (query) => {
  await openBoard([status('Doing', 'ACTIVE', issues(3))], `/projects/BLDR/issue/BLDR-3${query}`);
  await screen.findByRole('region', { name: 'Issue BLDR-3' });
  expect(cardLink('Doing').ariaCurrent).toBe('page');
});

test('has one card that Tab moves to, and gives it the focus once its issue is closed', async () => {
  await openBoard([status('To do', 'NOT_STARTED', issues(1, 2)), status('Doing', 'ACTIVE', issues(3))], '/projects/BLDR/issue/BLDR-3');
  const card = (name: string, index = 0) => cardLink(name, index);
  const stops = () => screen.getByRole('region', { name: 'Board' }).querySelectorAll('[tabindex="0"]');
  expect([...stops()]).toEqual([card('Doing')]);
  expect(card('Doing').ariaCurrent).toBe('page');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => {
    expect(document.activeElement).toBe(card('Doing'));
  });
  expect(card('Doing').ariaCurrent).toBeNull();
  fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
  expect(document.activeElement).toBe(card('To do'));
  // Not the first one, which would be the Tab stop anyway.
  fireEvent.keyDown(document.body, { key: 'j' });
  expect(document.activeElement).toBe(card('To do', 1));
  expect([...stops()]).toEqual([card('To do', 1)]);
});
