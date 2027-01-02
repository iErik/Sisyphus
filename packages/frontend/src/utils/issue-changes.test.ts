import { QueryClient } from '@tanstack/react-query';

import { expect, test } from 'vitest';
import { issueKeyFor, type Issue } from './issue.ts';
import { applyIssueChange } from './issue-changes.ts';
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
