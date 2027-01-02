import { QueryClient } from '@tanstack/react-query';
import { expect, test } from 'vitest';
import { issueKeyFor, type Issue } from './issue.ts';
import { applyIssueChange } from './issue-changes.ts';
import { issuesKeyFor, type ProjectIssues } from './issues.ts';
import { PROJECTS_KEY, type Project } from './projects.ts';

const gray = 'GRAY' as const;
const blue = 'BLUE' as const;
const listed = (number: number) => ({ id: `BLDR-${number.toString()}`, title: `Push ${number.toString()}`, priority: 'NONE' as const, assignee: null });
const status = (id: string, name: string, category: ProjectIssues['statuses'][number]['category'], count: number, nums: number[]) => ({
  id,
  name,
  category,
  color: gray,
  issueCount: count,
  issues: { issues: nums.map(listed), next: null },
});
const project = (): Project => ({ id: 'p1', name: 'Boulder', color: blue, prefix: 'BLDR', archivedAt: null, openIssueCount: 2, links: [] });
const saved = (statusId: string, category: ProjectIssues['statuses'][number]['category']) => ({
  id: 'BLDR-1',
  title: 'Push 1',
  priority: 'NONE' as const,
  assignee: null,
  status: { id: statusId, name: statusId === 'todo' ? 'To do' : 'Done', color: gray, category },
});
const fullIssue = (): Issue => ({
  id: 'BLDR-1',
  title: 'Push 1',
  description: 'About Push 1',
  priority: 'NONE',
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
