import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { issues, partOf, status } from '../../../testing/issues.ts';
import { mockIntersectionObserver } from '../../../testing/intersection-observer.ts';
import { ADA, answerMoreIssues, mockFetch, openApp, project, readQuery, refusal } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';
import { loadFormattedMarkdown } from '../Markdown/Markdown.tsx';

const fetchMock = mockFetch();
const TODO = status('To do', 'NOT_STARTED', issues(1, 2, 3));
const first = Object.assign({}, TODO.issues[0], { priority: 'HIGH' as const, assignee: ADA });
TODO.issues[0] = first;
const DONE = status('Done', 'DONE', issues(9));

beforeAll(loadFormattedMarkdown);
let intersection: ReturnType<typeof mockIntersectionObserver>;
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
  intersection = mockIntersectionObserver();
});

type Answers = Partial<Record<string, () => Promise<Response>>>;
/** Opens an address in Boulder. The other answers replace what the server says to queries with these names. */
function open(path: string, answers: Answers = {}, archivedAt: string | null = null) {
  const boulder = { ...project('Boulder', 'BLDR'), archivedAt };
  answerProjects(fetchMock, [boulder, project('Homelab', 'LAB')], [TODO, DONE]);
  const answerRest = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) => (answers[readQuery(init).name] ?? (() => answerRest?.(url, init) ?? never()))());
  openApp(path);
}
const never = () => new Promise<Response>(() => undefined);
const refuse = () => Promise.resolve(Response.json({ errors: [{ message: 'Refused' }] }));
const row = (number: number) => screen.findByRole('link', { name: new RegExp(`BLDR-${number.toString()}\\D`) });
const panel = (id = 'BLDR-1') => screen.findByRole('region', { name: `Issue ${id}` });
const windowFor = (id = 'BLDR-1') => screen.findByRole('dialog', { name: `Issue ${id}` });
const noPanel = () => {
  expect(screen.queryByRole('region', { name: /^Issue/ })).toBeNull();
};
const address = () => window.location.pathname + window.location.search;
const press = (key: string) => fireEvent.keyDown(document.activeElement ?? document.body, { key });

test('opens an issue next to the list, and leaves the focus there', async () => {
  open('/projects/BLDR');
  const link = await row(1);
  link.focus();
  fireEvent.click(link);
  const opened = within(await panel());
  opened.getByRole('heading', { name: 'Push 1' });
  await opened.findByText('About Push 1');
  const properties = opened.getAllByRole('listitem').map((item) => item.textContent.trim());
  expect(properties).toEqual(['To do', 'High', 'AAda']);
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1');
  expect(document.activeElement).toBe(link);
  expect(link.ariaCurrent).toBe('page');

  // The focus moves on without the panel, until Enter, which clicks a link.
  press('j');
  expect(document.activeElement).toBe(await row(2));
  await panel();
  fireEvent.click(await row(2));
  within(await panel('BLDR-2')).getByText('No assignee');
  expect(link.ariaCurrent).toBeNull();
  window.history.back();
  await panel();
  window.history.back();
  await waitFor(noPanel);
});

test.each([
  ['/projects/bldr/issue/bldr-1?a=b', '/projects/BLDR/issue/BLDR-1?a=b'],
  ['/projects/BLDR/issue/bldr-1', '/projects/BLDR/issue/BLDR-1'],
  ['/projects/LAB/issue/BLDR-1', '/projects/BLDR/issue/BLDR-1'],
])('leads from %s to the right address', async (path, right) => {
  open(path);
  await within(await panel()).findByRole('heading', { name: 'Push 1' });
  expect(address()).toBe(right);
});

test.each(['Escape', 'the button'])('closes with %s, and gives the focus back to the row', async (way) => {
  open('/projects/BLDR/issue/BLDR-2');
  const opened = within(await panel('BLDR-2'));
  const link = await row(2);
  if (way === 'Escape') {
    (await row(3)).focus();
    press('Escape');
  } else {
    fireEvent.click(opened.getByRole('button', { name: 'Close issue' }));
  }
  await waitFor(noPanel);
  expect(address()).toBe('/projects/BLDR');
  expect(document.activeElement).toBe(link);
});

// The row is in a collapsed group, or the address has the ID of something else on the page.
test.each(['BLDR-9', 'root'])('gives the focus to the page if %s has no row there', async (id) => {
  document.body.append(Object.assign(document.createElement('div'), { id: 'root' }));
  open(`/projects/BLDR/issue/${id}`);
  await panel(id);
  await row(1);
  press('Escape');
  await waitFor(noPanel);
  document.getElementById('root')?.remove();
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Boulder' }));
});

test('shows at once what is known, or why the list failed, while the issue loads', async () => {
  open('/projects/BLDR/issue/BLDR-1', { Issue: never });
  const opened = within(await panel());
  await opened.findByRole('heading', { name: 'Push 1' });
  opened.getByRole('button', { name: 'Change priority: High priority' });
  expect(opened.getByRole('status').textContent).toBe('Loading the issue…');
  expect(document.querySelector('.animate-appear-late')).not.toBeNull();
  cleanup();
  open('/projects/BLDR/issue/BLDR-1', { Issue: never, ProjectIssues: refuse });
  expect((await screen.findByRole('alert')).textContent).toContain('Refused');
});

test('leaves Escape to an open menu', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  await panel();
  fireEvent.click(await screen.findByRole('button', { name: 'Boulder, project menu' }));
  press('Escape');
  expect(screen.queryByRole('combobox')).toBeNull();
  // Closing would take a moment.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await panel();
});

test('has one issue that Tab moves to: the last with the focus, the open one, or the first', async () => {
  open('/projects/BLDR');
  await row(1);
  const stops = () =>
    screen.getAllByRole('link', { name: /BLDR-/ }).filter((link) => link.tabIndex === 0).map((link) => link.id);
  expect(stops()).toEqual(['BLDR-1']);
  fireEvent.click(await row(2));
  await panel('BLDR-2');
  expect(stops()).toEqual(['BLDR-2']);
  (await row(3)).focus();
  await waitFor(() => {
    expect(stops()).toEqual(['BLDR-3']);
  });
  fireEvent.click(screen.getByRole('button', { name: 'To do' }));
  fireEvent.click(screen.getByRole('button', { name: 'Done Show 1 issue' }));
  expect(stops()).toEqual(['BLDR-9']);
});

test('moves from the open issue with J and K, and scrolls the panel with the arrow keys', async () => {
  open('/projects/BLDR/issue/BLDR-2');
  const details = within(await panel('BLDR-2')).getByRole('group', { name: 'Details' });
  await row(2);
  details.focus();
  expect(press('ArrowDown')).toBe(true);
  expect(document.activeElement).toBe(details);
  press('k');
  expect(document.activeElement).toBe(await row(1));
  details.focus();
  press('j');
  expect(document.activeElement).toBe(await row(3));
});

test.each(['BLDR-99', 'nothing', 'BLDR-0'])('says that %s doesn’t exist, with a way back', async (id) => {
  open(`/projects/BLDR/issue/${id}`);
  const opened = within(await panel(id));
  await opened.findByRole('heading', { name: 'This issue doesn’t exist' });
  // It asks only about an ID that an issue can have.
  const asked = fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'Issue');
  expect(asked).toHaveLength(id === 'BLDR-99' ? 1 : 0);
  await row(1);
  fireEvent.click(opened.getByRole('button', { name: 'Back to the list' }));
  await waitFor(noPanel);
});

test('says why an issue failed to load, and can try again', async () => {
  const answers: Answers = { Issue: refuse };
  // Also in an archived project, where issues open like any other.
  open('/projects/BLDR/issue/BLDR-1', answers, '2027-01-31T12:00:00.000Z');
  const opened = within(await panel());
  expect((await opened.findByRole('alert')).textContent).toContain('Refused');
  answers['Issue'] = () => Promise.resolve(Response.json({ data: { issue: { ...first, description: '', descriptionVersion: 1, status: TODO } } }));
  fireEvent.click(opened.getByRole('button', { name: 'Try again' }));
  await waitFor(() => {
    expect(opened.getByRole('status').textContent).toBe('');
  });
  // Nothing in place of a description that is empty.
  expect(opened.getByRole('group').querySelectorAll('p:not([role])')).toHaveLength(0);
});

test.each([
  ['BLDR-1', /^The description isn’t loaded yet/],
  ['BLDR-99', /^This issue isn’t loaded yet/],
])('says once that the server can’t be reached, next to what is known about %s', async (id, message) => {
  open(`/projects/BLDR/issue/${id}`, { Issue: () => Promise.reject(new TypeError('Failed to fetch')) });
  const opened = within(await panel(id));
  await opened.findByText(message);
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  await row(1);
});

test.each(['Escape', 'the back button'])('expands with a replace step, and goes back to the panel with %s', async (way) => {
  open('/projects/BLDR/issue/BLDR-1');
  const openedPanel = within(await panel());
  await openedPanel.findByText('About Push 1');
  const expand = screen.getByRole('button', { name: 'Expand issue' });
  expand.focus();
  fireEvent.click(expand);
  const opened = within(await windowFor());
  opened.getByRole('heading', { name: 'Push 1' });
  await opened.findByText('About Push 1');
  expect((await row(1)).ariaCurrent).toBe('page');
  expect(opened.getAllByRole('term').map((item) => item.textContent)).toEqual(['Status', 'Priority', 'Assignee']);
  opened.getByRole('button', { name: 'Change priority: High priority' });
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1?expanded=true');
  if (way === 'Escape') pressEscape((await windowFor()) as HTMLDialogElement);
  else fireEvent.click(opened.getByRole('button', { name: 'Back to panel' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await panel('BLDR-1');
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Expand issue' }));
});

test.each(['?expanded=true', '?a=b'])('keeps the open row active with %s', async (query) => {
  open(`/projects/BLDR/issue/BLDR-2${query}`);
  await panel('BLDR-2');
  expect((await row(2)).ariaCurrent).toBe('page');
});

test('opens an expanded issue directly, also with lowercase or another project’s prefix', async () => {
  open('/projects/lab/issue/bldr-1?expanded=true');
  const opened = within(await windowFor('BLDR-1'));
  await opened.findByRole('heading', { name: 'Push 1' });
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1?expanded=true');
  await opened.findByText('About Push 1');
});

test('closes both the large window and the panel with X, and gives the focus back to the row', async () => {
  open('/projects/BLDR/issue/BLDR-2?expanded=true');
  const opened = within(await windowFor('BLDR-2'));
  fireEvent.click(opened.getByRole('button', { name: 'Close issue' }));
  await waitFor(noPanel);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(address()).toBe('/projects/BLDR');
  expect(document.activeElement).toBe(await row(2));
});

test('steps through the view in the large window without adding history steps', async () => {
  open('/projects/BLDR');
  fireEvent.click(await row(1));
  await panel('BLDR-1');
  fireEvent.click(await row(2));
  await panel('BLDR-2');
  fireEvent.click(within(await panel('BLDR-2')).getByRole('button', { name: 'Expand issue' }));
  const opened = within(await windowFor('BLDR-2'));
  fireEvent.click(opened.getByRole('button', { name: 'Previous issue' }));
  await waitFor(() => {
    expect(address()).toBe('/projects/BLDR/issue/BLDR-1?expanded=true');
  });
  const first = within(await windowFor('BLDR-1'));
  await first.findByRole('heading', { name: 'Push 1' });
  const announcement = first.getByText('Issue BLDR-1: Push 1');
  expect(announcement.getAttribute('role')).toBe('status');
  expect(announcement.getAttribute('aria-live')).toBe('polite');
  expect(first.getByRole('button', { name: 'Previous issue' }).hasAttribute('disabled')).toBe(true);
  for (const id of ['BLDR-2', 'BLDR-3']) {
    const current = within(await windowFor(id === 'BLDR-2' ? 'BLDR-1' : 'BLDR-2'));
    fireEvent.click(current.getByRole('button', { name: 'Next issue' }));
    await waitFor(() => {
      expect(address()).toBe(`/projects/BLDR/issue/${id}?expanded=true`);
    });
    const next = within(await windowFor(id));
    await next.findByRole('heading', { name: `Push ${id.slice(-1)}` });
    next.getByText(`Issue ${id}: Push ${id.slice(-1)}`);
  }
  // Done is collapsed, so its issue is skipped and there is nowhere further to go.
  expect(within(await windowFor('BLDR-3')).getByRole('button', { name: 'Next issue' }).hasAttribute('disabled')).toBe(true);
  window.history.back();
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await panel('BLDR-1');
  expect(address()).toBe('/projects/BLDR/issue/BLDR-1');
  window.history.back();
  await waitFor(noPanel);
  expect(address()).toBe('/projects/BLDR');
});

test('Next loads the current status first at its loaded end, and keeps the focus on Next', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5));
  const backlog = status('Backlog', 'NOT_STARTED', issues(9));
  answerProjects(fetchMock, [project('Boulder', 'BLDR')], [backlog, todo]);
  answerMoreIssues(fetchMock, [{ data: { status: partOf(todo, '3') } }]);
  openApp('/projects/BLDR/issue/BLDR-3?expanded=true');
  const opened = within(await windowFor('BLDR-3'));
  await opened.findByRole('heading', { name: 'Push 3' });
  const next = opened.getByRole('button', { name: 'Next issue' });
  next.focus();
  fireEvent.click(next);
  await waitFor(() => { expect(address()).toBe('/projects/BLDR/issue/BLDR-4?expanded=true'); });
  const nextWindow = within(await windowFor('BLDR-4'));
  await nextWindow.findByRole('heading', { name: 'Push 4' });
  expect(document.activeElement).toBe(nextWindow.getByRole('button', { name: 'Next issue' }));
  const asked = fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'MoreIssues');
  expect(asked).toHaveLength(1);
});

test('Next shows busy, ignores repeated presses, announces failure and can try again', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5));
  const late = Promise.withResolvers<object>();
  answerProjects(fetchMock, [project('Boulder', 'BLDR')], [todo]);
  answerMoreIssues(fetchMock, [late.promise, { data: { status: partOf(todo, '3') } }]);
  openApp('/projects/BLDR/issue/BLDR-3?expanded=true');
  const opened = within(await windowFor('BLDR-3'));
  await opened.findByRole('heading', { name: 'Push 3' });
  const next = opened.getByRole('button', { name: 'Next issue' });
  next.focus();
  fireEvent.click(next);
  fireEvent.click(next);
  await waitFor(() => {
    expect(next.getAttribute('aria-busy')).toBe('true');
    expect(next.getAttribute('aria-disabled')).toBe('true');
  });
  const asked = () => fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'MoreIssues');
  expect(asked()).toHaveLength(1);
  late.resolve(refusal('INTERNAL_SERVER_ERROR'));
  await waitFor(() => {
    expect(opened.getByText('Couldn’t load more issues in To do: Refused')).toBeTruthy();
  });
  expect(address()).toBe('/projects/BLDR/issue/BLDR-3?expanded=true');
  expect(next.hasAttribute('disabled')).toBe(false);
  expect(next.getAttribute('aria-busy')).toBeNull();
  expect(document.activeElement).toBe(next);
  fireEvent.click(next);
  await waitFor(() => { expect(address()).toBe('/projects/BLDR/issue/BLDR-4?expanded=true'); });
  expect(asked()).toHaveLength(2);
});

test('moving Previous while Next is loading clears busy and stale loading notice', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5));
  const late = Promise.withResolvers<object>();
  answerProjects(fetchMock, [project('Boulder', 'BLDR')], [todo]);
  answerMoreIssues(fetchMock, [late.promise]);
  openApp('/projects/BLDR/issue/BLDR-3?expanded=true');
  const opened = within(await windowFor('BLDR-3'));
  await opened.findByRole('heading', { name: 'Push 3' });
  const next = opened.getByRole('button', { name: 'Next issue' });
  next.focus();
  fireEvent.click(next);
  await waitFor(() => { expect(next.getAttribute('aria-busy')).toBe('true'); });
  fireEvent.click(opened.getByRole('button', { name: 'Previous issue' }));
  await waitFor(() => { expect(address()).toBe('/projects/BLDR/issue/BLDR-2?expanded=true'); });
  const second = within(await windowFor('BLDR-2'));
  await second.findByRole('heading', { name: 'Push 2' });
  const secondNext = second.getByRole('button', { name: 'Next issue' });
  expect(secondNext.getAttribute('aria-busy')).toBeNull();
  expect(secondNext.hasAttribute('disabled')).toBe(false);
  late.resolve({ data: { status: partOf(todo, '3') } });
  await screen.findByText('Push 4');
  await waitFor(() => {
    expect(address()).toBe('/projects/BLDR/issue/BLDR-2?expanded=true');
    expect(secondNext.getAttribute('aria-busy')).toBeNull();
  });
  fireEvent.click(secondNext);
  await waitFor(() => { expect(address()).toBe('/projects/BLDR/issue/BLDR-3?expanded=true'); });
  const returned = within(await windowFor('BLDR-3'));
  await returned.findByRole('heading', { name: 'Push 3' });
  const returnedNext = returned.getByRole('button', { name: 'Next issue' });
  expect(returnedNext.getAttribute('aria-busy')).toBeNull();
  expect(returnedNext.hasAttribute('disabled')).toBe(false);
  expect(returned.getByText('Issue BLDR-3: Push 3')).toBeTruthy();
  fireEvent.click(returnedNext);
  await waitFor(() => { expect(address()).toBe('/projects/BLDR/issue/BLDR-4?expanded=true'); });
});

test('Next does nothing when the status already has an error from elsewhere', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4));
  answerProjects(fetchMock, [project('Boulder', 'BLDR')], [todo]);
  answerMoreIssues(fetchMock, [refusal('INTERNAL_SERVER_ERROR')]);
  openApp('/projects/BLDR/issue/BLDR-3?expanded=true');
  const opened = within(await windowFor('BLDR-3'));
  await opened.findByRole('heading', { name: 'Push 3' });
  const section = screen.getByRole('list', { name: 'To do' }).closest('section') as Element;
  intersection.show(section);
  await screen.findByRole('alert');
  const next = opened.getByRole('button', { name: 'Next issue' });
  fireEvent.click(next);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(address()).toBe('/projects/BLDR/issue/BLDR-3?expanded=true');
  const asked = fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'MoreIssues');
  expect(asked).toHaveLength(1);
});

test('shows the loading and missing states in the large window', async () => {
  open('/projects/BLDR/issue/BLDR-1?expanded=true', { Issue: never });
  const opened = within(await windowFor('BLDR-1'));
  await opened.findByRole('heading', { name: 'Push 1' });
  opened.getByRole('button', { name: 'Change priority: High priority' });
  expect(opened.getByText('Loading the issue…').getAttribute('role')).toBe('status');
  opened.getByText('Issue BLDR-1: Push 1');
  expect(document.querySelector('.animate-appear-late')).not.toBeNull();
  cleanup();
  open('/projects/BLDR/issue/BLDR-99?expanded=true');
  const missing = within(await windowFor('BLDR-99'));
  await missing.findByRole('heading', { name: 'This issue doesn’t exist' });
  fireEvent.click(missing.getByRole('button', { name: 'Back to the list' }));
  await waitFor(noPanel);
  expect(address()).toBe('/projects/BLDR');
});
