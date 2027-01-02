import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { issues, partOf, status } from '../../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery, refusal } from '../../../testing/open-app.tsx';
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
  const trigger = await opened.findByRole('button', { name: 'Change assignee: Ada (ada@example.com)' });
  expect(trigger.textContent).toBe('AAda(ada@example.com)');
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
  fireEvent.click(screen.getByRole('option', { name: /other@example\.com/ }));
  await waitFor(() => {
    expect(changes().at(-1)).toEqual({ id: 'BLDR-1', assignee: 'other@example.com' });
  });
  const reassigned = await opened.findByRole('button', { name: 'Change assignee: Ada (other@example.com)' });
  expect(reassigned.textContent).toBe('AAda(other@example.com)');
  fireEvent.click(reassigned);
  await screen.findByRole('combobox', { name: 'Assign to' });
  fireEvent.click(screen.getByRole('option', { name: /Grace/ }));
  await waitFor(() => {
    expect(changes().at(-1)).toEqual({ id: 'BLDR-1', assignee: 'grace@example.com' });
  });
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change assignee: Grace' })).toBeTruthy();
  });
  expect(opened.getByRole('button', { name: 'Change assignee: Grace' }).textContent).toBe('GGrace');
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

test('keeps properties hidden until an archived project is known', async () => {
  let finishProject!: (response: Response) => void;
  const waiting = new Promise<Response>((resolve) => { finishProject = resolve; });
  open('/projects/BLDR/issue/BLDR-1', { Project: () => waiting });
  const opened = within(await panel());
  await opened.findByText('About Push 1');
  expect(opened.queryByRole('button', { name: /Change (status|priority|assignee)/ })).toBeNull();
  finishProject(Response.json({ data: { project: { ...project('Boulder', 'BLDR'), archivedAt: '2027-01-31T12:00:00.000Z' } } }));
  await opened.findByText('High priority');
  expect(opened.queryByRole('button', { name: /Change (status|priority|assignee)/ })).toBeNull();
});

test('disables the status picker until the project’s statuses arrive', async () => {
  let finishIssues!: (response: Response) => void;
  const waiting = new Promise<Response>((resolve) => { finishIssues = resolve; });
  open('/projects/BLDR/issue/BLDR-1', { ProjectIssues: () => waiting });
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  await waitFor(() => {
    expect(trigger).toHaveProperty('disabled', true);
  });
  fireEvent.click(trigger);
  expect(screen.queryByRole('combobox')).toBeNull();
  const rows = statuses();
  finishIssues(Response.json({ data: { project: { id: 'BLDR', statuses: rows.map((one) => partOf(one)) } } }));
  await waitFor(() => {
    expect(trigger).toHaveProperty('disabled', false);
  });
  fireEvent.click(trigger);
  expect(await screen.findByRole('combobox', { name: 'Change status' })).toBeTruthy();
});

test('refetches project issues when a change lands while they are still loading', async () => {
  const pending: Array<(response: Response) => void> = [];
  const answerIssues = () => new Promise<Response>((resolve) => { pending.push(resolve); });
  open('/projects/BLDR/issue/BLDR-1', { ProjectIssues: answerIssues });
  const opened = within(await panel());
  const priority = await opened.findByRole('button', { name: 'Change priority: High priority' });
  const status = await opened.findByRole('button', { name: 'Change status: To do' });
  expect(status).toHaveProperty('disabled', true);
  fireEvent.click(priority);
  await screen.findByRole('combobox', { name: 'Change priority' });
  fireEvent.click(screen.getByRole('option', { name: 'Urgent' }));
  await waitFor(() => {
    expect(changes().at(-1)).toEqual({ id: 'BLDR-1', priority: 'URGENT' });
  });
  const issuesCalls = () => fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'ProjectIssues').length;
  await waitFor(() => {
    expect(issuesCalls()).toBe(2);
  });
  const rows = statuses();
  for (const resolve of pending) {
    resolve(Response.json({ data: { project: { id: 'BLDR', statuses: rows.map((one) => partOf(one)) } } }));
  }
  expect(await screen.findByRole('region', { name: 'Board' })).toBeTruthy();
  await waitFor(() => {
    expect(status).toHaveProperty('disabled', false);
  });
});

test('disables the property controls while the server can’t be reached', async () => {
  open('/projects/BLDR/issue/BLDR-1', { Issue: () => Promise.reject(new TypeError('Failed to fetch')) });
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  await waitFor(() => {
    expect(trigger).toHaveProperty('disabled', true);
  });
  expect(opened.getByRole('button', { name: 'Change priority: High priority' })).toHaveProperty('disabled', true);
  expect(opened.getByRole('button', { name: 'Change assignee: Ada (ada@example.com)' })).toHaveProperty('disabled', true);
  fireEvent.click(trigger);
  expect(screen.queryByRole('combobox')).toBeNull();
});

const blue = 'BLUE' as const;
const DONE_ANSWER = {
  data: {
    changeIssue: {
      id: 'BLDR-1', title: 'Push 1', priority: 'HIGH', canDelete: true, assignee: ADA,
      status: { id: 'Done', name: 'Done', color: blue, category: 'DONE' },
    },
  },
};

function answerChangeOnce(first: () => Promise<Response>, then: () => Promise<Response>) {
  let calls = 0;
  return () => {
    calls += 1;
    return calls === 1 ? first() : then();
  };
}

test('shows a change at once, rolls a refusal back with the notice, and retries it', async () => {
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  const held = Promise.withResolvers<Response>();
  open('/projects/BLDR/issue/BLDR-1', {
    ChangeIssue: answerChangeOnce(
      () => held.promise,
      () => Promise.resolve(Response.json(DONE_ANSWER)),
    ),
  });
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }));
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change status: Done' })).toBeTruthy();
  });
  expect(within(screen.getByRole('list', { name: 'Statuses' })).getByRole('button', { name: 'Done 2' })).toBeTruthy();

  held.resolve(Response.json(refusal('PROJECT_ARCHIVED', 'The project is archived.')));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('BLDR-1 is back in To do');
  expect(alert.textContent).toContain('The project is archived.');
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change status: To do' })).toBeTruthy();
  });
  expect(within(screen.getByRole('list', { name: 'Statuses' })).getByRole('button', { name: 'Done 1' })).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change status: Done' })).toBeTruthy();
  });
  await waitFor(() => {
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

test('puts the failed-change notice inside the large window and closes it', async () => {
  open('/projects/BLDR/issue/BLDR-1?expanded=true', {
    ChangeIssue: () => Promise.resolve(Response.json(refusal('PROJECT_ARCHIVED', 'The project is archived.'))),
  });
  const dialog = await screen.findByRole('dialog', { name: 'Issue BLDR-1' });
  const opened = within(dialog);
  fireEvent.click(await opened.findByRole('button', { name: 'Change status: To do' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }));
  const alert = await opened.findByRole('alert');
  expect(alert.textContent).toContain('BLDR-1 is back in To do');
  expect(dialog.contains(alert)).toBe(true);
  fireEvent.click(opened.getByRole('button', { name: 'Close' }));
  await waitFor(() => {
    expect(opened.queryByRole('alert')).toBeNull();
  });
});

test('uses the priority wording for a refused priority change', async () => {
  open('/projects/BLDR/issue/BLDR-1', {
    ChangeIssue: () => Promise.resolve(Response.json(refusal('INTERNAL_SERVER_ERROR', 'The server had a problem.'))),
  });
  const opened = within(await panel());
  fireEvent.click(await opened.findByRole('button', { name: 'Change priority: High priority' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Urgent' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('BLDR-1’s priority is back to High');
  expect(alert.textContent).toContain('The server had a problem.');
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change priority: High priority' })).toBeTruthy();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => {
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

test('refetches the issue and project after an unreachable failure, and disables the controls', async () => {
  answerProjects(fetchMock, [project('Boulder', 'BLDR')], statuses(), PEOPLE);
  const answerRest = fetchMock.getMockImplementation();
  let offline = false;
  const calls = { issue: 0, project: 0 };
  fetchMock.mockImplementation((url, init) => {
    const { name } = readQuery(init);
    if (name === 'ChangeIssue') return Promise.reject(new TypeError('Failed to fetch'));
    if (name === 'Issue' && offline) {
      calls.issue += 1;
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    if (name === 'Project' && offline) {
      calls.project += 1;
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    return answerRest?.(url, init) ?? never();
  });
  openApp('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  const trigger = await opened.findByRole('button', { name: 'Change status: To do' });
  offline = true;
  fireEvent.click(trigger);
  fireEvent.click(await screen.findByRole('option', { name: 'Done' }));
  expect((await screen.findAllByText(/BLDR-1 is back in To do/)).length).toBeGreaterThan(0);
  expect((await screen.findAllByText(/Can’t reach the server/)).length).toBeGreaterThan(0);
  await waitFor(() => {
    expect(calls.issue).toBeGreaterThan(0);
    expect(calls.project).toBeGreaterThan(0);
  });
  await waitFor(() => {
    expect(opened.getByRole('button', { name: 'Change priority: High priority' })).toHaveProperty('disabled', true);
  });
});
