import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { issues, status } from '../../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';
import { loadFormattedMarkdown } from '../Markdown/Markdown.tsx';

const fetchMock = mockFetch();
const PEOPLE = [
  { name: 'Ada', email: ADA.email, role: 'ADMIN' as const },
  { name: 'Grace', email: 'grace@example.com', role: 'MEMBER' as const },
  { name: 'Ada', email: 'other@example.com', role: 'MEMBER' as const },
];

function statuses() {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2));
  todo.issues[0] = Object.assign({}, todo.issues[0], { priority: 'HIGH' as const, assignee: ADA });
  return [status('Backlog', 'NOT_STARTED'), todo, status('Doing', 'ACTIVE', issues(4)), status('Done', 'DONE', issues(3))];
}

beforeAll(loadFormattedMarkdown);
beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});

type Answers = Partial<Record<string, () => Promise<Response>>>;
function open(path: string, answers: Answers = {}, archivedAt: string | null = null) {
  const boulder = { ...project('Boulder', 'BLDR'), archivedAt };
  answerProjects(fetchMock, [boulder], statuses(), PEOPLE);
  const answerRest = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) => (answers[readQuery(init).name] ?? (() => answerRest?.(url, init) ?? never()))());
  openApp(path);
}
const never = () => new Promise<Response>(() => undefined);
const panel = (id = 'BLDR-1') => screen.findByRole('region', { name: `Issue ${id}` });
const changes = () =>
  fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'ChangeIssue').map(([, init]) => readQuery(init).variables);

test('lists statuses in board order, closes on the current one without a request, and changes with the keyboard', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  fireEvent.click(trigger);
  const field = await screen.findByRole('combobox', { name: 'Change status' });
  expect(document.querySelector('kbd')?.textContent).toBe('S');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['Backlog', 'To do', 'Doing', 'Done']);
  expect(screen.getByRole('option', { name: 'To do' }).getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(field, { key: 'Enter' });
  await waitFor(() => {
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  expect(changes()).toEqual([]);

  fireEvent.click(trigger);
  const again = await screen.findByRole('combobox', { name: 'Change status' });
  fireEvent.keyDown(again, { key: 'ArrowDown' });
  fireEvent.keyDown(again, { key: 'Enter' });
  await waitFor(() => {
    expect(changes()).toEqual([{ id: 'BLDR-1', status: 'Doing' }]);
  });
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change status: Doing' })).toBeTruthy();
  });
});

test('shows short priority labels visibly, full accessible names, and changes priority', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change priority: High priority' });
  expect(trigger.textContent).toBe('High');
  fireEvent.click(trigger);
  await screen.findByRole('combobox', { name: 'Change priority' });
  expect(document.querySelector('kbd')?.textContent).toBe('P');
  const options = screen.getAllByRole('option');
  expect(options.map((option) => option.textContent)).toEqual(['Urgent', 'High', 'Medium', 'Low', 'No priority']);
  expect(options.map((option) => option.getAttribute('aria-label'))).toEqual(['Urgent', 'High priority', 'Medium priority', 'Low priority', 'No priority']);
  expect(screen.getByRole('option', { name: 'High priority' }).getAttribute('aria-selected')).toBe('true');
  fireEvent.click(screen.getByRole('option', { name: 'Urgent' }));
  await waitFor(() => {
    expect(changes()).toEqual([{ id: 'BLDR-1', priority: 'URGENT' }]);
  });
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change priority: Urgent' })).toBeTruthy();
  });
});

test('puts you first among assignees, then others by name, shows duplicate emails, and assigns someone', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change assignee: Ada' });
  await waitFor(() => {
    expect(trigger).toHaveProperty('disabled', false);
  });
  fireEvent.click(trigger);
  await screen.findByRole('combobox', { name: 'Assign to' });
  expect(document.querySelector('kbd')?.textContent).toBe('A');
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([
    'AAdaada@example.comYou',
    'AAdaother@example.com',
    'GGrace',
    'No assignee',
  ]);
  fireEvent.click(screen.getByRole('option', { name: /Grace/ }));
  await waitFor(() => {
    expect(changes()).toEqual([{ id: 'BLDR-1', assignee: 'grace@example.com' }]);
  });
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change assignee: Grace' })).toBeTruthy();
  });
});

test('opens the picker inside the large window and moves the issue to the top of its new status in the list', async () => {
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  open('/projects/BLDR/issue/BLDR-1?expanded=true');
  const dialog = await screen.findByRole('dialog', { name: 'Issue BLDR-1' });
  const opened = within(dialog);
  fireEvent.click(await opened.findByRole('button', { name: 'Change status: To do' }));
  const field = await screen.findByRole('combobox', { name: 'Change status' });
  expect(dialog.contains(field)).toBe(true);
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }));
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change status: Done' })).toBeTruthy();
  });
  const tiles = within(screen.getByRole('list', { name: 'Statuses' }));
  await waitFor(() => {
    expect(tiles.getByRole('button', { name: 'Done 2' })).toBeTruthy();
  });
  expect(tiles.getByRole('button', { name: 'To do 1' })).toBeTruthy();
  fireEvent.click(tiles.getByRole('button', { name: 'Done 2' }));
  const rows = within(screen.getByRole('list', { name: 'Done' }))
    .getAllByRole('listitem')
    .map((row) => /BLDR-\d+/.exec(row.textContent)?.[0]);
  expect(rows).toEqual(['BLDR-1', 'BLDR-3']);
  expect(fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'Accounts')).toHaveLength(1);
});

test.each(['panel', 'window'])('keeps properties as plain text in an archived project (%s)', async (place) => {
  open(place === 'window' ? '/projects/BLDR/issue/BLDR-1?expanded=true' : '/projects/BLDR/issue/BLDR-1', {}, '2027-01-31T12:00:00.000Z');
  const root = within(place === 'window' ? await screen.findByRole('dialog', { name: 'Issue BLDR-1' }) : await panel());
  await root.findByText('To do');
  root.getByText('High priority');
  expect(root.queryByRole('button', { name: /Change (status|priority|assignee)/ })).toBeNull();
});

test('disables the property controls while the server can’t be reached', async () => {
  open('/projects/BLDR/issue/BLDR-1', { Issue: () => Promise.reject(new TypeError('Failed to fetch')) });
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  await waitFor(() => {
    expect(trigger).toHaveProperty('disabled', true);
  });
  expect(opened.getByRole('button', { name: 'Change priority: High priority' })).toHaveProperty('disabled', true);
  expect(opened.getByRole('button', { name: 'Change assignee: Ada' })).toHaveProperty('disabled', true);
  fireEvent.click(trigger);
  expect(screen.queryByRole('combobox')).toBeNull();
});
