import { QueryClient } from '@tanstack/react-query';

import { expect, test, vi } from 'vitest';
import type { Api } from './api.ts';
import { RequestError } from './api.ts';
import { issueKeyFor, type Issue } from './issue.ts';
import { applyIssueChange, changeIssue, retryFailedIssueChange } from './issue-changes.ts';
import { issuesKeyFor, type ProjectIssues } from './issues.ts';
import { PROJECTS_KEY, type Project } from './projects.ts';

const gray = 'GRAY' as const;
const blue = 'BLUE' as const;
const listed = (number: number) => ({ id: `BLDR-${number.toString()}`, title: `Push ${number.toString()}`, priority: 'NONE' as const, canDelete: true, assignee: null });
const status = (id: string, name: string, category: ProjectIssues['statuses'][number]['category'], count: number, nums: number[]) => ({
  id,
  name,
  category,
  color: gray,
  issueCount: count,
  issues: { issues: nums.map(listed), next: null },
});
const project = (): Project => ({ id: 'p1', name: 'Boulder', color: blue, prefix: 'BLDR', archivedAt: null, openIssueCount: 2, links: [] });
const saved = (statusId: string, category: ProjectIssues['statuses'][number]['category'], name = statusId === 'todo' ? 'To do' : 'Done') => ({
  id: 'BLDR-1',
  title: 'Push 1',
  priority: 'NONE' as const,
  canDelete: true,
  assignee: null,
  status: { id: statusId, name, color: gray, category },
});
const fullIssue = (): Issue => ({
  id: 'BLDR-1',
  title: 'Push 1',
  description: 'About Push 1',
  descriptionVersion: 1,
  priority: 'NONE',
  canDelete: true,
  assignee: null,
  status: { id: 'todo', name: 'To do', color: gray, category: 'NOT_STARTED' },
});

function setUp() {
  const queryClient = new QueryClient();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 2, [1, 2]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], project());
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [project()]);
  return queryClient;
}

test('moves an issue to the top of its new status and adjusts counts from the server’s answer', async () => {
  const queryClient = setUp();
  await applyIssueChange(queryClient, 'BLDR', saved('done', 'DONE'));
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
});

test('opens an issue again when it moves into an open status, and keeps counts when only priority changes', async () => {
  const queryClient = setUp();
  await applyIssueChange(queryClient, 'BLDR', saved('done', 'DONE'));
  await applyIssueChange(queryClient, 'BLDR', { ...saved('todo', 'NOT_STARTED'), priority: 'HIGH' });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses[0]?.issues.issues.map((issue) => [issue.id, issue.priority])).toEqual([
    ['BLDR-1', 'HIGH'],
    ['BLDR-2', 'NONE'],
  ]);
  await applyIssueChange(queryClient, 'BLDR', { ...saved('todo', 'NOT_STARTED'), priority: 'LOW', assignee: { name: 'Ada', email: 'ada@example.com' } });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    priority: 'LOW',
    assignee: { name: 'Ada', email: 'ada@example.com' },
  });
});

test('cancels an in-flight project query before writing the new open count', async () => {
  const queryClient = setUp();
  let started!: () => void;
  const isStarted = new Promise<void>((resolve) => { started = resolve; });
  let finish!: (value: Project) => void;
  const stale = new Promise<Project>((resolve) => { finish = resolve; });
  void queryClient.query({
    queryKey: [...PROJECTS_KEY, 'BLDR'],
    queryFn: () => {
      started();
      return stale;
    },
  }).catch(() => undefined);
  await isStarted;
  await applyIssueChange(queryClient, 'BLDR', saved('done', 'DONE'));
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  finish(project());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
});

test('moves an issue outside the loaded page into an empty partial target status', async () => {
  const queryClient = setUp();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 50, [1, 2]),
      { id: 'partial', name: 'Partial', category: 'DONE', color: gray, issueCount: 3, issues: { issues: [], next: 'cursor' } },
    ],
  });
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-99'), { ...fullIssue(), id: 'BLDR-99', title: 'Push 99' });
  await applyIssueChange(queryClient, 'BLDR', { ...saved('partial', 'DONE', 'Partial'), id: 'BLDR-99', title: 'Push 99' });
  let issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses[0]).toMatchObject({ issueCount: 49 });
  expect(issues?.statuses[0]?.issues.issues.map((issue) => issue.id)).toEqual(['BLDR-1', 'BLDR-2']);
  expect(issues?.statuses[1]?.issueCount).toBe(4);
  expect(issues?.statuses[1]?.issues).toEqual({ issues: [listed(99)], next: 'cursor' });

  await applyIssueChange(queryClient, 'BLDR', { ...saved('partial', 'DONE', 'Partial'), id: 'BLDR-2', title: 'Push 2' });
  issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses[0]?.issueCount).toBe(48);
  expect(issues?.statuses[1]?.issueCount).toBe(5);
  expect(issues?.statuses[1]?.issues).toEqual({ issues: [listed(2), listed(99)], next: 'cursor' });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(0);
});

test('updates the issue and project open count when only the issue cache exists', async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], project());
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [project()]);
  await applyIssueChange(queryClient, 'BLDR', saved('done', 'DONE'));
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))).toBeUndefined();
});

const savedStatus = (statusId: string, category: ProjectIssues['statuses'][number]['category'], name = statusId === 'todo' ? 'To do' : 'Done') =>
  saved(statusId, category, name);

function mockApi(answers: Array<Promise<unknown> | (() => Promise<unknown>)>) {
  const query = vi.fn();
  for (const answer of answers) {
    query.mockImplementationOnce(() => (typeof answer === 'function' ? answer() : answer));
  }
  return { query, api: { query } as unknown as Api };
}

test('shows a status and the next property at once, saves them in order, and keeps both changes', async () => {
  const queryClient = setUp();
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([first.promise, second.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];

  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);

  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
  expect(query).toHaveBeenCalledTimes(1);
  expect(query.mock.calls[0]?.[1]).toEqual({ id: 'BLDR-1', status: 'done' });

  first.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'NONE' } });
  expect(await one).toBe(true);
  await vi.waitFor(() => { expect(query).toHaveBeenCalledTimes(2); });
  expect(query.mock.calls[1]?.[1]).toEqual({ id: 'BLDR-1', priority: 'HIGH' });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');

  second.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await two).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
});

test('rolls back only a refused change, restores its old place and counts, and keeps a later change', async () => {
  const queryClient = setUp();
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([first.promise, second.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];

  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  first.reject(new RequestError('refused', 'The project is archived.', { code: 'PROJECT_ARCHIVED' }));
  expect(await one).toBe(false);

  await vi.waitFor(() => { expect(query).toHaveBeenCalledTimes(2); });
  expect(query.mock.calls[1]?.[1]).toEqual({ id: 'BLDR-1', priority: 'HIGH' });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('todo');
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 2, ['BLDR-1', 'BLDR-2']],
    ['done', 1, ['BLDR-3']],
  ]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(2);

  second.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'HIGH' } });
  expect(await two).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
});

test('sends a failed change again on retry and shows it at once', async () => {
  const queryClient = setUp();
  const retry = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([
    () => Promise.reject(new RequestError('refused', 'The server had a problem.', { code: 'INTERNAL_SERVER_ERROR' })),
    retry.promise,
  ]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];

  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(false);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('todo');
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);

  const retrying = retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1');
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1]?.[1]).toEqual({ id: 'BLDR-1', status: 'done' });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  retry.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await retrying).toBe(true);
});
