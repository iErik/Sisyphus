import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { issues, status } from '../../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';

const fetchMock = mockFetch();
const TODO = status('To do', 'NOT_STARTED', issues(1, 2, 3));
const first = Object.assign({}, TODO.issues[0], { priority: 'HIGH' as const, assignee: ADA });
TODO.issues[0] = first;
const DONE = status('Done', 'DONE', issues(9));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
});

type Answer = () => Promise<Response>;
/** Opens an address in Boulder. If given, `answer` is what the server says about a single issue. */
function open(path: string, answer?: Answer) {
  answerProjects(fetchMock, [project('Boulder', 'BLDR'), project('Homelab', 'LAB')], [TODO, DONE]);
  const answerRest = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) =>
    answer && readQuery(init).name === 'Issue' ? answer() : (answerRest?.(url, init) ?? Promise.reject(new Error())),
  );
  openApp(path);
}
const row = (number: number) => screen.findByRole('link', { name: new RegExp(`BLDR-${number.toString()}\\D`) });
const panel = (id = 'BLDR-1') => screen.findByRole('region', { name: `Issue ${id}` });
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
  expect(properties).toEqual(['To do', 'High priority', 'AAda']);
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

test('shows at once what the list knows, while the rest loads', async () => {
  open('/projects/BLDR', () => new Promise(() => undefined));
  fireEvent.click(await row(1));
  const opened = within(await panel());
  opened.getByRole('heading', { name: 'Push 1' });
  opened.getByText('High priority');
  expect(opened.getByRole('status').textContent).toBe('Loading the issue…');
  expect(document.querySelector('.animate-appear-late')).not.toBeNull();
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
    fireEvent.click(opened.getByRole('link', { name: 'Close issue' }));
  }
  await waitFor(noPanel);
  expect(address()).toBe('/projects/BLDR');
  expect(document.activeElement).toBe(link);
});

test('gives the focus to the page if a collapsed group hides the row', async () => {
  open('/projects/BLDR/issue/BLDR-9');
  within(await panel('BLDR-9')).getByRole('link', { name: 'Close issue' }).focus();
  await screen.findByRole('button', { name: /^Done/ });
  press('Escape');
  await waitFor(noPanel);
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Boulder' }));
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
  press('Escape');
  await waitFor(noPanel);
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
  fireEvent.click(screen.getByRole('button', { name: /^To do/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Done/ }));
  expect(stops()).toEqual(['BLDR-9']);
});

test('moves from the open issue with J and K, and scrolls the panel with the arrow keys', async () => {
  open('/projects/BLDR/issue/BLDR-2');
  const details = within(await panel('BLDR-2')).getByRole('group', { name: 'Details' });
  await row(2);
  details.focus();
  expect(press('ArrowDown')).toBe(true);
  expect(press('ArrowUp')).toBe(true);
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
  let answer: Answer = () => Promise.resolve(Response.json({ errors: [{ message: 'Refused' }] }));
  open('/projects/BLDR/issue/BLDR-1', () => answer());
  const opened = within(await panel());
  expect((await opened.findByRole('alert')).textContent).toContain('Refused');
  answer = () => Promise.resolve(Response.json({ data: { issue: { ...first, description: '', status: TODO } } }));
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
  open(`/projects/BLDR/issue/${id}`, () => Promise.reject(new TypeError('Failed to fetch')));
  const opened = within(await panel(id));
  await opened.findByText(message);
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  await row(1);
});
