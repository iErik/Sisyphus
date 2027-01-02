import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, type ReactNode } from 'react';
import { cleanup, renderHook, waitFor } from '@testing-library/react';

import { afterEach, expect, test, vi } from 'vitest';
import type { Api } from './api.ts';
import { RequestError } from './api.ts';
import { changeIssueDescription, issueKeyFor, type Issue } from './issue.ts';
import { changeIssue, clearIssueChanges, retryFailedIssueChange, useFailedIssueChange } from './issue-changes.ts';
import { issuesKeyFor, removeIssueFromCache, type ProjectIssues } from './issues.ts';
import { PROJECTS_KEY, updateProject, updateProjectLinks, type Project, type ProjectSettings } from './projects.ts';
import { endSession, refreshSession, startSession } from './session.ts';

afterEach(cleanup);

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
  const { api } = mockApi([Promise.resolve({ changeIssue: saved('done', 'DONE') })]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' })).toBe(true);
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
  const { api } = mockApi([
    Promise.resolve({ changeIssue: saved('done', 'DONE') }),
    Promise.resolve({ changeIssue: { ...saved('todo', 'NOT_STARTED'), priority: 'HIGH' } }),
    Promise.resolve({
      changeIssue: {
        ...saved('todo', 'NOT_STARTED'),
        priority: 'LOW',
        assignee: { name: 'Ada', email: 'ada@example.com' },
      },
    }),
  ]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'todo' })).toBe(true);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses[0]?.issues.issues.map((issue) => [issue.id, issue.priority])).toEqual([
    ['BLDR-1', 'HIGH'],
    ['BLDR-2', 'NONE'],
  ]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'LOW' })).toBe(true);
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
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  await new Promise((resolve) => setTimeout(resolve, 0));
  finish(project());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
  held.resolve({ changeIssue: saved('done', 'DONE') });
  expect(await result).toBe(true);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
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
  const { api } = mockApi([
    Promise.resolve({ changeIssue: { ...saved('partial', 'DONE', 'Partial'), id: 'BLDR-99', title: 'Push 99' } }),
    Promise.resolve({ changeIssue: { ...saved('partial', 'DONE', 'Partial'), id: 'BLDR-2', title: 'Push 2' } }),
  ]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-99', { status: 'partial' })).toBe(true);
  let issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses[0]).toMatchObject({ issueCount: 49 });
  expect(issues?.statuses[0]?.issues.issues.map((issue) => issue.id)).toEqual(['BLDR-1', 'BLDR-2']);
  expect(issues?.statuses[1]?.issueCount).toBe(4);
  expect(issues?.statuses[1]?.issues).toEqual({ issues: [listed(99)], next: 'cursor' });

  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'partial' })).toBe(true);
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
  const { api } = mockApi([Promise.resolve({ changeIssue: saved('done', 'DONE') })]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' })).toBe(true);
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

function watchNotice(queryClient: QueryClient) {
  return renderHook(() => useFailedIssueChange('BLDR'), {
    wrapper: ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: queryClient }, children),
  });
}

test('keeps a pending change through a refetch and writes the saved value on success', async () => {
  const queryClient = setUp();
  const beforeIssues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = beforeIssues?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');

  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  await refetch(queryClient, issuesKeyFor('BLDR'), beforeIssues);
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], project());
  await refetch(queryClient, PROJECTS_KEY, [project()]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);

  held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await result).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  // The server now counts the saved change; its refetch settles the count.
  const savedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], savedProject);
  await refetch(queryClient, PROJECTS_KEY, [savedProject]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
});

test('keeps a refreshed position while a property change is pending and after it fails', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const change = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 2, [2, 1]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  let todo = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[0];
  expect(todo?.issues.issues.map((issue) => issue.id)).toEqual(['BLDR-2', 'BLDR-1']);
  expect(todo?.issues.issues[1]).toMatchObject({ id: 'BLDR-1', priority: 'HIGH' });
  expect(todo?.issueCount).toBe(2);

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await change).toBe(false);
  todo = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[0];
  expect(todo?.issues.issues.map((issue) => issue.id)).toEqual(['BLDR-2', 'BLDR-1']);
  expect(todo?.issues.issues[1]).toMatchObject({ id: 'BLDR-1', priority: 'NONE' });
  expect(todo?.issueCount).toBe(2);
});

test('keeps a pending property change when a description save writes the issue', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const described = { ...fullIssue(), description: 'New words', descriptionVersion: 2 };
  const { api } = mockApi([
    held.promise,
    Promise.resolve({ changeIssue: described }),
  ]);
  const change = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  await changeIssueDescription(api, queryClient, 'BLDR-1', 'New words', 1);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    description: 'New words',
    descriptionVersion: 2,
    priority: 'HIGH',
  });

  held.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'HIGH' } });
  expect(await change).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    description: 'New words',
    descriptionVersion: 2,
    priority: 'HIGH',
  });
});

test('rolls back without drifting counts when a refetch replaced the cache while the change was pending', async () => {
  const queryClient = setUp();
  const beforeIssues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = beforeIssues?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  await refetch(queryClient, issuesKeyFor('BLDR'), beforeIssues);
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], project());
  await refetch(queryClient, PROJECTS_KEY, [project()]);
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => one.issueCount)).toEqual([1, 2]);

  held.reject(new RequestError('refused', 'The project is archived.', { code: 'PROJECT_ARCHIVED' }));
  expect(await result).toBe(false);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('todo');
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 2, ['BLDR-1', 'BLDR-2']],
    ['done', 1, ['BLDR-3']],
  ]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(2);
});

test('keeps a later queued change when an unreachable failure refetches the caches', async () => {
  const queryClient = setUp();
  const beforeIssues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([first.promise, second.promise]);
  const statuses = beforeIssues?.statuses ?? [];
  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  first.reject(new RequestError('unreachable', 'Can’t reach the server.'));
  expect(await one).toBe(false);

  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), beforeIssues);
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], project());
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [project()]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({ status: { id: 'todo' }, priority: 'HIGH' });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[0]?.issues.issues[0]).toMatchObject({ id: 'BLDR-1', priority: 'HIGH' });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((oneStatus) => oneStatus.issueCount)).toEqual([2, 1]);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);

  second.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'HIGH' } });
  expect(await two).toBe(true);
  expect(query).toHaveBeenCalledTimes(2);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('HIGH');
});

test('cancels an in-flight project query when back-to-back status changes cross open and closed', async () => {
  const queryClient = setUp();
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([first.promise, second.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);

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

  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'todo' }, { statuses });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(2);
  finish({ ...project(), openIssueCount: 0 });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(2);

  first.resolve({ changeIssue: savedStatus('done', 'DONE') });
  await vi.waitFor(() => { expect(query).toHaveBeenCalledTimes(2); });
  second.resolve({ changeIssue: savedStatus('todo', 'NOT_STARTED') });
  expect(await one).toBe(true);
  expect(await two).toBe(true);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(2);
});

test('uses the refreshed cache as the base for a change made after an unreachable failure', async () => {
  const queryClient = setUp();
  const second = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    () => Promise.reject(new RequestError('unreachable', 'Can’t reach the server.')),
    second.promise,
  ]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(false);

  const refreshedIssue: Issue = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' } };
  const refreshedStatuses: ProjectIssues['statuses'] = [
    status('todo', 'To do', 'NOT_STARTED', 1, [2]),
    status('done', 'Done', 'DONE', 2, [1, 3]),
  ];
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), refreshedIssue);
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), { id: 'p1', statuses: refreshedStatuses });
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], { ...project(), openIssueCount: 1 });
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [{ ...project(), openIssueCount: 1 }]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');

  const next = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({ status: { id: 'done' }, priority: 'HIGH' });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  second.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await next).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({ status: { id: 'done' }, priority: 'HIGH' });
});

test('a newer change to the same property supersedes an old failure, so retry cannot undo it', async () => {
  const queryClient = setUp();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([
    () => Promise.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' })),
    second.promise,
  ]);
  const notice = watchNotice(queryClient);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'URGENT' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current?.title).toBe('BLDR-1’s priority is back to No priority');
  });

  const newer = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'LOW' });
  await waitFor(() => {
    expect(notice.result.current).toBeUndefined();
  });
  expect(retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1')).toBeUndefined();
  second.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'LOW' } });
  expect(await newer).toBe(true);
  expect(query).toHaveBeenCalledTimes(2);
  expect(query.mock.calls[1]?.[1]).toEqual({ id: 'BLDR-1', priority: 'LOW' });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('LOW');
});

test('a change to another property keeps a still-relevant failure notice and its retry', async () => {
  const queryClient = setUp();
  const second = Promise.withResolvers<unknown>();
  const retry = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([
    () => Promise.reject(new RequestError('refused', 'The project is archived.', { code: 'PROJECT_ARCHIVED' })),
    second.promise,
    retry.promise,
  ]);
  const notice = watchNotice(queryClient);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current?.title).toBe('BLDR-1 is back in To do');
  });

  const priority = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  await waitFor(() => {
    expect(notice.result.current?.title).toBe('BLDR-1 is back in To do');
  });
  second.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'HIGH' } });
  expect(await priority).toBe(true);
  expect(notice.result.current?.title).toBe('BLDR-1 is back in To do');

  const retrying = retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1');
  expect(retrying).toBeDefined();
  expect(query.mock.calls[2]?.[1]).toEqual({ id: 'BLDR-1', status: 'done' });
  retry.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await retrying).toBe(true);
});

test('uses the assignee’s name in the failure title and says unassigned when there was none', async () => {
  const withAssignee = setUp();
  const issue = withAssignee.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'));
  if (!issue) throw new Error('The issue should be in the cache.');
  withAssignee.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), { ...issue, assignee: { name: 'Ada', email: 'ada@example.com' } });
  const named = mockApi([() => Promise.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }))]);
  const namedNotice = watchNotice(withAssignee);
  expect(await changeIssue(withAssignee, named.api, 'BLDR', 'BLDR-1', { assignee: null })).toBe(false);
  await waitFor(() => {
    expect(namedNotice.result.current?.title).toBe('BLDR-1 is back to Ada');
  });
  namedNotice.unmount();

  const unassigned = setUp();
  const plain = mockApi([() => Promise.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }))]);
  const plainNotice = watchNotice(unassigned);
  expect(await changeIssue(unassigned, plain.api, 'BLDR', 'BLDR-1', { assignee: 'ada@example.com' })).toBe(false);
  await waitFor(() => {
    expect(plainNotice.result.current?.title).toBe('BLDR-1 is back to unassigned');
  });
});

test('shows the generic reason for empty or non-Error failures and replaces the notice on a newer failure', async () => {
  const queryClient = setUp();
  const retry = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([
    () => Promise.reject(new Error('   ')),
    () => {
      const failure: unknown = 'not an error';
      return Promise.reject(failure as Error);
    },
  ]);
  const notice = watchNotice(queryClient);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current).toMatchObject({
      title: 'BLDR-1’s priority is back to No priority',
      reason: 'The server had a problem, so the change wasn’t saved.',
    });
  });
  const firstId = notice.result.current?.id;

  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current?.id).not.toBe(firstId);
    expect(notice.result.current).toMatchObject({
      title: 'BLDR-1 is back in To do',
      reason: 'The server had a problem, so the change wasn’t saved.',
    });
  });

  query.mockImplementationOnce(() => retry.promise);
  const retrying = retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1');
  expect(retrying).toBeDefined();
  expect(query.mock.calls[2]?.[1]).toEqual({ id: 'BLDR-1', status: 'done' });
  retry.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await retrying).toBe(true);
});

test('clears notices, pending changes and old failures when the session resets', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([
    () => Promise.reject(new RequestError('refused', 'The project is archived.', { code: 'PROJECT_ARCHIVED' })),
    held.promise,
  ]);
  const notice = watchNotice(queryClient);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current).toBeDefined();
  });
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const pending = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(query).toHaveBeenCalledTimes(2);

  const sessionApi = { ...api, get: vi.fn().mockResolvedValue({ account: null }), post: vi.fn() } as unknown as Api;
  await refreshSession(queryClient, sessionApi);
  await waitFor(() => {
    expect(notice.result.current).toBeUndefined();
  });
  expect(retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1')).toBeUndefined();
  held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await pending).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(notice.result.current).toBeUndefined();
});

test.each(['start', 'end'] as const)('clears a failed change when a session %ss', async (reset) => {
  const queryClient = setUp();
  const { api } = mockApi([() => Promise.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }))]);
  const notice = watchNotice(queryClient);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current).toBeDefined();
  });
  const sessionApi = { ...api, get: vi.fn().mockResolvedValue({ account: null }), post: vi.fn().mockResolvedValue({}) } as unknown as Api;
  if (reset === 'start') startSession(queryClient, sessionApi, { id: '1', name: 'Ada', email: 'ada@example.com', role: 'admin' });
  else await endSession(sessionApi, queryClient);
  await waitFor(() => {
    expect(notice.result.current).toBeUndefined();
  });
  expect(retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1')).toBeUndefined();
});

function refetch<T>(queryClient: QueryClient, queryKey: readonly unknown[], data: T) {
  return queryClient.query({ queryKey, queryFn: () => Promise.resolve(data), staleTime: -1 });
}

test('a refused status change for an issue outside the loaded list leaves no row in either status', async () => {
  const queryClient = setUp();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      { ...status('todo', 'To do', 'NOT_STARTED', 3, [1, 2]), issues: { issues: [listed(1), listed(2)], next: 'cursor' } },
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  const unlisted: Issue = { ...fullIssue(), id: 'BLDR-99', title: 'Push 99' };
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-99'), unlisted);
  const withThree = { ...project(), openIssueCount: 3 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], withThree);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [withThree]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const rowIds = () => queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)]);
  const openCounts = () => [
    queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount,
    queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount,
  ];

  const held = Promise.withResolvers<unknown>();
  const saved = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise, saved.promise]);
  const failed = changeIssue(queryClient, api, 'BLDR', 'BLDR-99', { status: 'done' }, { statuses });
  expect(rowIds()).toEqual([
    ['todo', 2, ['BLDR-1', 'BLDR-2']],
    ['done', 2, ['BLDR-99', 'BLDR-3']],
  ]);
  expect(openCounts()).toEqual([2, 2]);
  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await failed).toBe(false);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-99'))?.status.id).toBe('todo');
  expect(rowIds()).toEqual([
    ['todo', 3, ['BLDR-1', 'BLDR-2']],
    ['done', 1, ['BLDR-3']],
  ]);
  expect(openCounts()).toEqual([3, 3]);

  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-99', { status: 'done' }, { statuses });
  expect(rowIds()).toEqual([
    ['todo', 2, ['BLDR-1', 'BLDR-2']],
    ['done', 2, ['BLDR-99', 'BLDR-3']],
  ]);
  saved.resolve({
    changeIssue: {
      id: 'BLDR-99',
      title: 'Push 99',
      priority: 'NONE',
      canDelete: true,
      assignee: null,
      status: { id: 'done', name: 'Done', color: gray, category: 'DONE' },
    },
  });
  expect(await result).toBe(true);
  expect(rowIds()).toEqual([
    ['todo', 2, ['BLDR-1', 'BLDR-2']],
    ['done', 2, ['BLDR-99', 'BLDR-3']],
  ]);
  expect(openCounts()).toEqual([2, 2]);
});

test('adopts a refreshed priority during a pending change and rolls back to it', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  const grace = { name: 'Grace', email: 'grace@example.com' };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), {
    ...fullIssue(),
    title: 'Renamed',
    priority: 'LOW',
    assignee: grace,
  });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    title: 'Renamed',
    priority: 'HIGH',
    assignee: grace,
  });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[0]?.issues.issues[0]).toMatchObject({
    id: 'BLDR-1',
    title: 'Renamed',
    priority: 'HIGH',
    assignee: grace,
  });

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await result).toBe(false);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    title: 'Renamed',
    priority: 'LOW',
    assignee: grace,
  });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[0]?.issues.issues[0]).toMatchObject({
    id: 'BLDR-1',
    title: 'Renamed',
    priority: 'LOW',
    assignee: grace,
  });
});

test('adopts a refreshed status, fixes open counts, reapplies pending changes and rolls back to the refreshed state', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });

  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  const refreshedIssues: ProjectIssues = {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 1, [2]),
      status('done', 'Done', 'DONE', 2, [1, 3]),
    ],
  };
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  await refetch(queryClient, issuesKeyFor('BLDR'), refreshedIssues);
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);

  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    status: { id: 'done' },
    priority: 'HIGH',
  });
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)]))
    .toEqual([
      ['todo', 1, ['BLDR-2']],
      ['done', 2, ['BLDR-1', 'BLDR-3']],
    ]);
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses[1]?.issues.issues[0]).toMatchObject({
    id: 'BLDR-1',
    priority: 'HIGH',
  });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await result).toBe(false);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    status: { id: 'done' },
    priority: 'NONE',
  });
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  expect(issues?.statuses[1]?.issues.issues[0]).toMatchObject({ id: 'BLDR-1', priority: 'NONE' });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
});

test('adopts a refreshed status when the project refreshed first, without double-counting open issues', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  const refreshedProject = { ...project(), openIssueCount: 1 };
  const refreshedIssues: ProjectIssues = {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 1, [2]),
      status('done', 'Done', 'DONE', 2, [1, 3]),
    ],
  };
  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  await refetch(queryClient, issuesKeyFor('BLDR'), refreshedIssues);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await result).toBe(false);
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
});

test('adopts a status the server saved after an unreachable answer, keeping a later change', async () => {
  const queryClient = setUp();
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([first.promise, second.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  first.reject(new RequestError('unreachable', 'Can’t reach the server.'));
  expect(await one).toBe(false);
  await vi.waitFor(() => { expect(query).toHaveBeenCalledTimes(2); });

  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  const refreshedIssues: ProjectIssues = {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 1, [2]),
      status('done', 'Done', 'DONE', 2, [1, 3]),
    ],
  };
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  await refetch(queryClient, issuesKeyFor('BLDR'), refreshedIssues);
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    status: { id: 'done' },
    priority: 'HIGH',
  });
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'));
  expect(issues?.statuses.map((entry) => [entry.id, entry.issueCount, entry.issues.issues.map((issue) => issue.id)])).toEqual([
    ['todo', 1, ['BLDR-2']],
    ['done', 2, ['BLDR-1', 'BLDR-3']],
  ]);
  expect(issues?.statuses[1]?.issues.issues[0]).toMatchObject({ id: 'BLDR-1', priority: 'HIGH' });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);

  second.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await two).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    status: { id: 'done' },
    priority: 'HIGH',
  });
  expect(queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
});

test.each(['saved', 'refused'] as const)('an abandoned queue stops sending and writing when its in-flight change is %s', async (outcome) => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { query, api } = mockApi([held.promise]);
  const notice = watchNotice(queryClient);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  expect(query).toHaveBeenCalledTimes(1);

  clearIssueChanges(queryClient);
  const sentinel = { ...fullIssue(), title: 'Untouched' };
  queryClient.setQueryData(issueKeyFor('BLDR', 'BLDR-1'), sentinel);
  if (outcome === 'saved') held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  else held.reject(new RequestError('refused', 'No', { code: 'NOT_ALLOWED' }));
  expect(await one).toBe(false);
  expect(await two).toBe(false);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(query).toHaveBeenCalledTimes(1);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    title: 'Untouched',
    status: { id: 'todo' },
    priority: 'NONE',
  });
  expect(notice.result.current).toBeUndefined();
});

const openCounts = (queryClient: QueryClient) => [
  queryClient.getQueryData<Project>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount,
  queryClient.getQueryData<Project[]>(PROJECTS_KEY)?.[0]?.openIssueCount,
];

test('settles the open count when a project refresh arrives before the saved status answer', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // The server had already applied the change when these project queries answered.
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);

  held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
});

test('settles the open count when project queries refresh after the saved status answer', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });

  held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('adopts a changed status in a priority response and adjusts the open counts once', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  expect(openCounts(queryClient)).toEqual([2, 2]);

  // A refresh that already saw the server's new closed status arrives while the change is pending.
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);

  held.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await result).toBe(true);
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))).toMatchObject({
    priority: 'HIGH',
    status: { id: 'done' },
  });
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('adjusts open counts when a priority response changes the status without a prior refresh', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });

  held.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('clears the failure notice when a refetch confirms the server saved the failed change', async () => {
  const queryClient = setUp();
  const { api } = mockApi([() => Promise.reject(new RequestError('unreachable', 'Can’t reach the server.'))]);
  const notice = watchNotice(queryClient);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current?.title).toBe('BLDR-1 is back in To do');
  });

  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  await waitFor(() => {
    expect(notice.result.current).toBeUndefined();
  });
  expect(retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1')).toBeUndefined();
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.status.id).toBe('done');
});

test('updates the failure notice title when a refetch carries another person’s value', async () => {
  const queryClient = setUp();
  const { api } = mockApi([() => Promise.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }))]);
  const notice = watchNotice(queryClient);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' })).toBe(false);
  await waitFor(() => {
    expect(notice.result.current?.title).toBe('BLDR-1’s priority is back to No priority');
  });
  const noticeId = notice.result.current?.id;

  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), { ...fullIssue(), priority: 'LOW' });
  await waitFor(() => {
    expect(notice.result.current).toMatchObject({
      id: noticeId,
      title: 'BLDR-1’s priority is back to Low',
      reason: 'No.',
    });
  });
  expect(queryClient.getQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'))?.priority).toBe('LOW');
  expect(retryFailedIssueChange(queryClient, 'BLDR', 'BLDR-1')).toBeDefined();
});

test('rebases a failed queue when a project refetch confirms the saved change before the issue refetch', async () => {
  const queryClient = setUp();
  const { api } = mockApi([() => Promise.reject(new RequestError('unreachable', 'Can’t reach the server.'))]);
  const notice = watchNotice(queryClient);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(false);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  // The server had saved the change, and the project queries answer before the issue query does.
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);
  expect(notice.result.current?.title).toBe('BLDR-1 is back in To do');

  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  expect(openCounts(queryClient)).toEqual([1, 1]);
  await waitFor(() => {
    expect(notice.result.current).toBeUndefined();
  });
  const refreshedIssues: ProjectIssues = {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 1, [2]),
      status('done', 'Done', 'DONE', 2, [1, 3]),
    ],
  };
  await refetch(queryClient, issuesKeyFor('BLDR'), refreshedIssues);
  expect(openCounts(queryClient)).toEqual([1, 1]);
  expect(queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount])).toEqual([
    ['todo', 1],
    ['done', 2],
  ]);
});

test.each([
  ['source', 'saved'],
  ['source', 'refused'],
  ['target', 'saved'],
  ['target', 'refused'],
] as const)('reapplies pending status counts after loading more rows in the %s status when the change is %s', async (where, outcome) => {
  const queryClient = new QueryClient();
  const initial: ProjectIssues = {
    id: 'p1',
    statuses: [
      { ...status('todo', 'To do', 'NOT_STARTED', 3, [1, 2]), issues: { issues: [listed(1), listed(2)], next: 'todo-more' } },
      { ...status('done', 'Done', 'DONE', 2, [3]), issues: { issues: [listed(3)], next: 'done-more' } },
    ],
  };
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), initial);
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  const three = { ...project(), openIssueCount: 3 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], three);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [three]);
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const pending = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses: initial.statuses });
  const counts = () => queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map((issue) => issue.id)]);
  expect(counts()).toEqual([
    ['todo', 2, ['BLDR-2']],
    ['done', 3, ['BLDR-1', 'BLDR-3']],
  ]);

  // MoreIssues starts from the cached status and appends rows, but replaces issueCount with the server's count.
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), (old) => old && {
    ...old,
    statuses: old.statuses.map((one) => {
      if (where === 'source' && one.id === 'todo') {
        return { ...one, issueCount: 3, issues: { ...one.issues, issues: [...one.issues.issues, listed(5)] } };
      }
      if (where === 'target' && one.id === 'done') {
        return { ...one, issueCount: 2, issues: { ...one.issues, issues: [...one.issues.issues, listed(4)] } };
      }
      return one;
    }),
  });
  expect(counts()).toEqual(where === 'source'
    ? [
      ['todo', 2, ['BLDR-2', 'BLDR-5']],
      ['done', 3, ['BLDR-1', 'BLDR-3']],
    ]
    : [
      ['todo', 2, ['BLDR-2']],
      ['done', 3, ['BLDR-1', 'BLDR-3', 'BLDR-4']],
    ]);

  if (outcome === 'saved') {
    held.resolve({ changeIssue: savedStatus('done', 'DONE') });
    expect(await pending).toBe(true);
    expect(counts()).toEqual(where === 'source'
      ? [
        ['todo', 2, ['BLDR-2', 'BLDR-5']],
        ['done', 3, ['BLDR-1', 'BLDR-3']],
      ]
      : [
        ['todo', 2, ['BLDR-2']],
        ['done', 3, ['BLDR-1', 'BLDR-3', 'BLDR-4']],
      ]);
    expect(openCounts(queryClient)).toEqual([2, 2]);
  } else {
    held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
    expect(await pending).toBe(false);
    expect(counts()).toEqual(where === 'source'
      ? [
        ['todo', 3, ['BLDR-1', 'BLDR-2', 'BLDR-5']],
        ['done', 2, ['BLDR-3']],
      ]
      : [
        ['todo', 3, ['BLDR-1', 'BLDR-2']],
        ['done', 2, ['BLDR-3', 'BLDR-4']],
      ]);
    expect(openCounts(queryClient)).toEqual([3, 3]);
  }
});

test.each(['project', 'projects'] as const)('keeps the open count when a pre-save %s refresh arrives before the saved done answer', async (which) => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([1, 1]);

  const unsavedProject = { ...project(), openIssueCount: 2 };
  if (which === 'project') await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], unsavedProject);
  else await refetch(queryClient, PROJECTS_KEY, [unsavedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  held.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test.each(['project', 'projects'] as const)('keeps the open count when a pre-save %s refresh arrives before a priority answer that changes the status', async (which) => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { priority: 'HIGH' }, { statuses });
  expect(openCounts(queryClient)).toEqual([2, 2]);

  const unsavedProject = { ...project(), openIssueCount: 2 };
  if (which === 'project') await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], unsavedProject);
  else await refetch(queryClient, PROJECTS_KEY, [unsavedProject]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  held.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), priority: 'HIGH' } });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('keeps open-count tracking when deleting another issue while a status change is pending', async () => {
  const queryClient = setUp();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 4]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  const three = { ...project(), openIssueCount: 3 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], three);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [three]);
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const pending = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([2, 2]);

  // Deleting another open issue decrements the optimistic count by one more, not by two.
  removeIssueFromCache(queryClient, 'BLDR', { id: 'BLDR-2', statusId: 'todo', isOpen: true });
  expect(openCounts(queryClient)).toEqual([1, 1]);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // A delayed project refetch that cannot answer must not bring the count out of step either.
  const delayed = Promise.withResolvers<Project>();
  const refresh = queryClient.query({
    queryKey: [...PROJECTS_KEY, 'BLDR'],
    queryFn: () => delayed.promise,
    staleTime: -1,
  }).catch(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // The pending change never reached the server; rolling it back restores its open issue.
  held.reject(new RequestError('unreachable', 'Can’t reach the server.'));
  expect(await pending).toBe(false);
  delayed.reject(new Error('unreachable'));
  await refresh;
  expect(openCounts(queryClient)).toEqual([2, 2]);
});

test.each(['project', 'projects'] as const)('keeps the open count when a post-save %s refresh is followed by an unreachable rollback and another refresh', async (which) => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // The server already saved the change, so the project query reflects it while the mutation is pending.
  const savedProject = { ...project(), openIssueCount: 1 };
  if (which === 'project') await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], savedProject);
  else await refetch(queryClient, PROJECTS_KEY, [savedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  held.reject(new RequestError('unreachable', 'Can’t reach the server.'));
  expect(await result).toBe(false);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  // The follow-up refresh from the failed change answers before the issue refetch.
  if (which === 'project') await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], savedProject);
  else await refetch(queryClient, PROJECTS_KEY, [savedProject]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  const moved = { ...fullIssue(), status: { id: 'done', name: 'Done', color: gray, category: 'DONE' as const } };
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), moved);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test.each(['settings', 'links'] as const)('keeps the optimistic open count when %s replace the project cache during a pending status change', async (which) => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([1, 1]);

  if (which === 'settings') {
    const settings: ProjectSettings = {
      ...project(),
      description: 'About Boulder',
      hasIssues: true,
      statuses: [
        { id: 'todo', name: 'To do', category: 'NOT_STARTED', color: gray, isBacklog: false, issueCount: 2 },
        { id: 'done', name: 'Done', category: 'DONE', color: gray, isBacklog: false, issueCount: 1 },
      ],
    };
    const router = { state: { location: { href: '/projects/BLDR/settings' } } } as unknown as Parameters<typeof updateProject>[1];
    await updateProject(queryClient, router, 'BLDR', settings);
  } else {
    updateProjectLinks(queryClient, project(), (links) => [...links, { id: 'l1', name: 'Docs', url: 'https://example.com' }]);
  }
  expect(openCounts(queryClient)).toEqual([1, 1]);

  held.resolve({ changeIssue: saved('done', 'DONE') });
  expect(await result).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  const savedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], savedProject);
  await refetch(queryClient, PROJECTS_KEY, [savedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('keeps both close deltas when a two-issue project refreshes after the first saves and the second is refused', async () => {
  const queryClient = setUp();
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { api } = mockApi([first.promise, second.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];

  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([0, 0]);

  first.resolve({ changeIssue: savedStatus('done', 'DONE') });
  expect(await one).toBe(true);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  // The server saved the first issue and still counts the second as open.
  const refreshedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  second.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await two).toBe(false);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], refreshedProject);
  await refetch(queryClient, PROJECTS_KEY, [refreshedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // A confirmed issue snapshot still showing it open leaves the count settled.
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('keeps a refused change from drifting after an unrelated server count change moved by the same amount', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // Another issue closed on the server while this issue was still open there.
  const movedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], movedProject);
  await refetch(queryClient, PROJECTS_KEY, [movedProject]);

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await result).toBe(false);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], movedProject);
  await refetch(queryClient, PROJECTS_KEY, [movedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('restores the pending close delta when a confirmed issue snapshot shows the issue still open', async () => {
  const queryClient = setUp();
  const held = Promise.withResolvers<unknown>();
  const { api } = mockApi([held.promise]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const result = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses });

  // An unrelated issue closed, so the new server count is one lower without this change.
  const movedProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], movedProject);
  await refetch(queryClient, PROJECTS_KEY, [movedProject]);

  // The issue query confirms this issue is still open, so its pending close still applies to the new count.
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  expect(openCounts(queryClient)).toEqual([0, 0]);

  held.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await result).toBe(false);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test('reconciles a settled issue in the ledger after another client reopens it, so reusing it keeps the count', async () => {
  const queryClient = setUp();
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const heldB = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldB.promise,
    Promise.resolve({ changeIssue: savedStatus('done', 'DONE') }),
  ]);

  // Close BLDR-2 (still pending) and BLDR-1 (confirmed while BLDR-2 keeps the ledger alive).
  const closingB = changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(true);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  // The server count reflects BLDR-1 closed while BLDR-2 is still open.
  const closedAProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], closedAProject);
  await refetch(queryClient, PROJECTS_KEY, [closedAProject]);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  // Another client reopens BLDR-1, so the server counts both issues open again.
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  expect(openCounts(queryClient)).toEqual([1, 1]);
  const reopenedIssues: ProjectIssues = {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 2, [1, 2]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  };
  await refetch(queryClient, issuesKeyFor('BLDR'), reopenedIssues);
  const reopenedProject = { ...project(), openIssueCount: 2 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], reopenedProject);
  await refetch(queryClient, PROJECTS_KEY, [reopenedProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // Changing BLDR-1's priority reuses its ledger entry without losing BLDR-2's pending close.
  const priorityApi = mockApi([Promise.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), priority: 'HIGH' } })]);
  const priority = changeIssue(queryClient, priorityApi.api, 'BLDR', 'BLDR-1', { priority: 'HIGH' });
  expect(openCounts(queryClient)).toEqual([1, 1]);
  expect(await priority).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // Closing the reopened issue is also counted once from the new snapshot.
  const closeApi = mockApi([Promise.resolve({ changeIssue: savedStatus('done', 'DONE') })]);
  const closingA = changeIssue(queryClient, closeApi.api, 'BLDR', 'BLDR-1', { status: 'done' });
  expect(openCounts(queryClient)).toEqual([0, 0]);
  expect(await closingA).toBe(true);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  // Reopening it again and letting BLDR-2 settle leaves just BLDR-1 open.
  const openApi = mockApi([Promise.resolve({ changeIssue: savedStatus('todo', 'NOT_STARTED') })]);
  expect(await changeIssue(queryClient, openApi.api, 'BLDR', 'BLDR-1', { status: 'todo' })).toBe(true);
  heldB.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2' } });
  expect(await closingB).toBe(true);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  const settledProject = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], settledProject);
  await refetch(queryClient, PROJECTS_KEY, [settledProject]);
  expect(openCounts(queryClient)).toEqual([1, 1]);
});

test.each(['list', 'issue'] as const)('splits an aggregate open movement across settled issues when a confirmed %s snapshot reopens them', async (snapshot) => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 3]),
      status('done', 'Done', 'DONE', 0, []),
    ],
  });
  for (const number of [1, 2, 3]) {
    queryClient.setQueryData<Issue>(issueKeyFor('BLDR', `BLDR-${number.toString()}`), {
      ...fullIssue(),
      id: `BLDR-${number.toString()}`,
      title: `Push ${number.toString()}`,
    });
  }
  const three = { ...project(), openIssueCount: 3 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], three);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [three]);

  const heldC = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldC.promise,
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-1', title: 'Push 1' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2' } }),
  ]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const closingC = changeIssue(queryClient, api, 'BLDR', 'BLDR-3', { status: 'done' }, { statuses });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses })).toBe(true);

  // The server applied the first two closes while BLDR-3 is still pending here.
  const afterCloses = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterCloses);
  await refetch(queryClient, PROJECTS_KEY, [afterCloses]);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  // Another client reopens both closed issues; the project count moves by two before their snapshots arrive.
  const reopened = { ...project(), openIssueCount: 3 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], reopened);
  await refetch(queryClient, PROJECTS_KEY, [reopened]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  if (snapshot === 'list') {
    await refetch(queryClient, issuesKeyFor('BLDR'), {
      id: 'p1',
      statuses: [
        status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 3]),
        status('done', 'Done', 'DONE', 0, []),
      ],
    });
  } else {
    await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), { ...fullIssue(), id: 'BLDR-1', title: 'Push 1' });
    await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  }
  expect(openCounts(queryClient)).toEqual([2, 2]);

  // Refusing the pending close returns to the fully open server state without leftover movement.
  heldC.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await closingC).toBe(false);
  expect(openCounts(queryClient)).toEqual([3, 3]);
});

test.each(['list', 'issue'] as const)('splits an aggregate open movement across settled issues when a %s snapshot resolves before the project count fetch that started first', async (snapshot) => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 3]),
      status('done', 'Done', 'DONE', 0, []),
    ],
  });
  for (const number of [1, 2, 3]) {
    queryClient.setQueryData<Issue>(issueKeyFor('BLDR', `BLDR-${number.toString()}`), {
      ...fullIssue(),
      id: `BLDR-${number.toString()}`,
      title: `Push ${number.toString()}`,
    });
  }
  const three = { ...project(), openIssueCount: 3 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], three);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [three]);

  const heldC = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldC.promise,
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-1', title: 'Push 1' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2' } }),
  ]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];
  const closingC = changeIssue(queryClient, api, 'BLDR', 'BLDR-3', { status: 'done' }, { statuses });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses })).toBe(true);

  const afterCloses = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterCloses);
  await refetch(queryClient, PROJECTS_KEY, [afterCloses]);
  expect(openCounts(queryClient)).toEqual([0, 0]);

  const reopened = { ...project(), openIssueCount: 3 };
  const singleStarted = Promise.withResolvers<undefined>();
  const singleResult = Promise.withResolvers<Project>();
  const singleQuery = queryClient.query({
    queryKey: [...PROJECTS_KEY, 'BLDR'],
    queryFn: () => {
      singleStarted.resolve(undefined);
      return singleResult.promise;
    },
    staleTime: -1,
  }).catch(() => undefined);
  await singleStarted.promise;
  const projectsStarted = Promise.withResolvers<undefined>();
  const projectsResult = Promise.withResolvers<Project[]>();
  const projectsQuery = queryClient.query({
    queryKey: PROJECTS_KEY,
    queryFn: () => {
      projectsStarted.resolve(undefined);
      return projectsResult.promise;
    },
    staleTime: -1,
  }).catch(() => undefined);
  await projectsStarted.promise;

  if (snapshot === 'list') {
    await refetch(queryClient, issuesKeyFor('BLDR'), {
      id: 'p1',
      statuses: [
        status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 3]),
        status('done', 'Done', 'DONE', 0, []),
      ],
    });
  } else {
    await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), { ...fullIssue(), id: 'BLDR-1', title: 'Push 1' });
    await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  }
  expect(openCounts(queryClient)).toEqual([2, 2]);

  singleResult.resolve(reopened);
  projectsResult.resolve([reopened]);
  await Promise.all([singleQuery, projectsQuery]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  heldC.reject(new RequestError('refused', 'No.', { code: 'NOT_ALLOWED' }));
  expect(await closingC).toBe(false);
  expect(openCounts(queryClient)).toEqual([3, 3]);
});

test('splits a mixed uncertain snapshot movement across settled issues when the project count fetch resolves last', async () => {
  const queryClient = new QueryClient();
  const four = (): ProjectIssues => ({
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 4, [1, 2, 3, 4]),
      status('done', 'Done', 'DONE', 0, []),
    ],
  });
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), four());
  for (const number of [1, 2, 3, 4]) {
    queryClient.setQueryData<Issue>(issueKeyFor('BLDR', `BLDR-${number.toString()}`), {
      ...fullIssue(),
      id: `BLDR-${number.toString()}`,
      title: `Push ${number.toString()}`,
    });
  }
  const fourProject = { ...project(), openIssueCount: 4 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], fourProject);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [fourProject]);
  const statuses = four().statuses;

  const heldKeeper = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldKeeper.promise,
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-1', title: 'Push 1' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-3', title: 'Push 3', priority: 'HIGH' } }),
  ]);
  const keeper = changeIssue(queryClient, api, 'BLDR', 'BLDR-4', { priority: 'HIGH' }, { statuses });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-3', { priority: 'HIGH' }, { statuses })).toBe(true);

  const afterCloses = { ...project(), openIssueCount: 2 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterCloses);
  await refetch(queryClient, PROJECTS_KEY, [afterCloses]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  const afterServerChanges = { ...project(), openIssueCount: 3 };
  const singleStarted = Promise.withResolvers<undefined>();
  const singleResult = Promise.withResolvers<Project>();
  const singleQuery = queryClient.query({
    queryKey: [...PROJECTS_KEY, 'BLDR'],
    queryFn: () => {
      singleStarted.resolve(undefined);
      return singleResult.promise;
    },
    staleTime: -1,
  }).catch(() => undefined);
  await singleStarted.promise;
  const projectsStarted = Promise.withResolvers<undefined>();
  const projectsResult = Promise.withResolvers<Project[]>();
  const projectsQuery = queryClient.query({
    queryKey: PROJECTS_KEY,
    queryFn: () => {
      projectsStarted.resolve(undefined);
      return projectsResult.promise;
    },
    staleTime: -1,
  }).catch(() => undefined);
  await projectsStarted.promise;

  await refetch(queryClient, issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 4]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  expect(openCounts(queryClient)).toEqual([3, 3]);

  singleResult.resolve(afterServerChanges);
  projectsResult.resolve([afterServerChanges]);
  await Promise.all([singleQuery, projectsQuery]);
  expect(openCounts(queryClient)).toEqual([3, 3]);

  heldKeeper.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-4', title: 'Push 4', priority: 'HIGH' } });
  expect(await keeper).toBe(true);
  expect(openCounts(queryClient)).toEqual([3, 3]);
});

test('matches mixed settled changes individually after a newer entry cannot use an older movement', async () => {
  const queryClient = new QueryClient();
  const four = (): ProjectIssues => ({
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 4, [1, 2, 3, 4]),
      status('done', 'Done', 'DONE', 0, []),
    ],
  });
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), four());
  for (const number of [1, 2, 3, 4]) {
    queryClient.setQueryData<Issue>(issueKeyFor('BLDR', `BLDR-${number.toString()}`), {
      ...fullIssue(),
      id: `BLDR-${number.toString()}`,
      title: `Push ${number.toString()}`,
    });
  }
  const fourProject = { ...project(), openIssueCount: 4 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], fourProject);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [fourProject]);
  const statuses = four().statuses;

  const heldKeeper = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldKeeper.promise,
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-1', title: 'Push 1' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-3', title: 'Push 3', priority: 'HIGH' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('done', 'DONE'), id: 'BLDR-2', title: 'Push 2', priority: 'HIGH' } }),
    Promise.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-3', title: 'Push 3', priority: 'HIGH' } }),
  ]);
  const keeper = changeIssue(queryClient, api, 'BLDR', 'BLDR-4', { priority: 'HIGH' }, { statuses });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'done' }, { statuses })).toBe(true);

  const afterCloses = { ...project(), openIssueCount: 2 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterCloses);
  await refetch(queryClient, PROJECTS_KEY, [afterCloses]);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-3', { priority: 'HIGH' }, { statuses })).toBe(true);

  // The server has applied the two later reopens and the close of BLDR-3, for a net increase of one.
  const afterServerChanges = { ...project(), openIssueCount: 3 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterServerChanges);
  await refetch(queryClient, PROJECTS_KEY, [afterServerChanges]);
  expect(openCounts(queryClient)).toEqual([3, 3]);

  // Reusing the other entries moves their since sequence past that movement, so only BLDR-1 can consume it.
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { priority: 'HIGH' }, { statuses })).toBe(true);
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-3', { priority: 'HIGH' }, { statuses })).toBe(true);

  await refetch(queryClient, issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 3, [1, 2, 4]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  expect(openCounts(queryClient)).toEqual([3, 3]);

  heldKeeper.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-4', title: 'Push 4', priority: 'HIGH' } });
  expect(await keeper).toBe(true);
  expect(openCounts(queryClient)).toEqual([3, 3]);
});

test('does not record a phantom movement from the first project count snapshot', async () => {
  const queryClient = new QueryClient();
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 2, [1, 2]),
      status('done', 'Done', 'DONE', 1, [3]),
    ],
  });
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-2'), { ...fullIssue(), id: 'BLDR-2', title: 'Push 2' });
  const heldKeeper = Promise.withResolvers<unknown>();
  const { api } = mockApi([
    heldKeeper.promise,
    Promise.resolve({ changeIssue: savedStatus('done', 'DONE') }),
  ]);
  const keeper = changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { priority: 'HIGH' });
  expect(await changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'done' })).toBe(true);

  const afterClose = { ...project(), openIssueCount: 1 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], afterClose);
  await refetch(queryClient, PROJECTS_KEY, [afterClose]);
  expect(openCounts(queryClient)).toEqual([1, 1]);

  // Reopening it elsewhere must show one more open issue than the snapshot, not consume a phantom movement.
  await refetch(queryClient, issueKeyFor('BLDR', 'BLDR-1'), fullIssue());
  expect(openCounts(queryClient)).toEqual([2, 2]);

  heldKeeper.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-2', title: 'Push 2', priority: 'HIGH' } });
  expect(await keeper).toBe(true);
});

test('matches multiple pending optimistic changes to a project count snapshot', async () => {
  const queryClient = new QueryClient();
  const closedIssue = (number: number): Issue => ({
    ...fullIssue(),
    id: `BLDR-${number.toString()}`,
    title: `Push ${number.toString()}`,
    status: { id: 'done', name: 'Done', color: gray, category: 'DONE' },
  });
  queryClient.setQueryData<ProjectIssues>(issuesKeyFor('BLDR'), {
    id: 'p1',
    statuses: [
      status('todo', 'To do', 'NOT_STARTED', 0, []),
      status('done', 'Done', 'DONE', 2, [1, 2]),
    ],
  });
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-1'), closedIssue(1));
  queryClient.setQueryData<Issue>(issueKeyFor('BLDR', 'BLDR-2'), closedIssue(2));
  const none = { ...project(), openIssueCount: 0 };
  queryClient.setQueryData<Project>([...PROJECTS_KEY, 'BLDR'], none);
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, [none]);
  const statuses = queryClient.getQueryData<ProjectIssues>(issuesKeyFor('BLDR'))?.statuses ?? [];

  const first = Promise.withResolvers<unknown>();
  const second = Promise.withResolvers<unknown>();
  const { api } = mockApi([first.promise, second.promise]);
  const one = changeIssue(queryClient, api, 'BLDR', 'BLDR-1', { status: 'todo' }, { statuses });
  const two = changeIssue(queryClient, api, 'BLDR', 'BLDR-2', { status: 'todo' }, { statuses });
  expect(openCounts(queryClient)).toEqual([2, 2]);

  const reopened = { ...project(), openIssueCount: 2 };
  await refetch(queryClient, [...PROJECTS_KEY, 'BLDR'], reopened);
  await refetch(queryClient, PROJECTS_KEY, [reopened]);
  expect(openCounts(queryClient)).toEqual([2, 2]);

  first.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-1', title: 'Push 1' } });
  second.resolve({ changeIssue: { ...savedStatus('todo', 'NOT_STARTED'), id: 'BLDR-2', title: 'Push 2' } });
  expect(await one).toBe(true);
  expect(await two).toBe(true);
  expect(openCounts(queryClient)).toEqual([2, 2]);
});
