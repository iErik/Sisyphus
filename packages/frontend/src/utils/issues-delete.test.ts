import { QueryClient } from '@tanstack/react-query';
import { expect, test } from 'vitest';
import { issues, partOf, status } from '../testing/issues.ts';
import { project } from '../testing/open-app.tsx';
import { removeIssueFromCache } from './issues.ts';
import { PROJECTS_KEY } from './projects.ts';

test('removes a deleted issue from lists and counts at once, and keeps other statuses as they are', () => {
  const queryClient = new QueryClient();
  const boulder = { ...project('Boulder', 'BLDR'), openIssueCount: 2 };
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 4, 5));
  const done = status('Done', 'DONE', issues(3));
  const issuesKey = [...PROJECTS_KEY, 'BLDR', 'issues'];
  const settingsKey = [...PROJECTS_KEY, 'BLDR', 'settings'];
  queryClient.setQueryData(issuesKey, { id: 'BLDR', statuses: [partOf(todo), partOf(done)] });
  queryClient.setQueryData(PROJECTS_KEY, [boulder]);
  queryClient.setQueryData([...PROJECTS_KEY, 'BLDR'], boulder);
  queryClient.setQueryData(settingsKey, { ...boulder, hasIssues: true, statuses: [{ ...partOf(todo), isBacklog: false, issues: undefined }, { ...partOf(done), isBacklog: false, issues: undefined }] });
  removeIssueFromCache(queryClient, 'BLDR', { id: 'BLDR-1', statusId: 'To do', isOpen: true });
  const cached = queryClient.getQueryData<{ statuses: { id: string; issueCount: number; issues: { issues: { id: string }[]; next: string | null } }[] }>(issuesKey);
  expect(cached?.statuses.map((one) => [one.id, one.issueCount, one.issues.issues.map(({ id }) => id), one.issues.next])).toEqual([
    ['To do', 3, ['BLDR-2', 'BLDR-4'], '3'],
    ['Done', 1, ['BLDR-3'], null],
  ]);
  expect(queryClient.getQueryData<{ openIssueCount: number }[]>(PROJECTS_KEY)?.[0]?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<{ openIssueCount: number }>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<{ openIssueCount: number; hasIssues: boolean; statuses: { id: string; issueCount: number }[] }>(settingsKey)).toMatchObject({
    openIssueCount: 1,
    hasIssues: true,
    statuses: [{ id: 'To do', issueCount: 3 }, { id: 'Done', issueCount: 1 }],
  });

  removeIssueFromCache(queryClient, 'BLDR', { id: 'BLDR-3', statusId: 'Done', isOpen: false });
  expect(queryClient.getQueryData<{ openIssueCount: number }>([...PROJECTS_KEY, 'BLDR'])?.openIssueCount).toBe(1);
  expect(queryClient.getQueryData<{ hasIssues: boolean }>(settingsKey)?.hasIssues).toBe(true);
});
