import { QueryClient } from '@tanstack/react-query';
import { expect, test } from 'vitest';
import type { ProjectIssuesQuery } from '../graphql/graphql.ts';
import { PROJECTS_KEY, type ProjectSettings } from './projects.ts';
import { reorderStatusesInCache } from './statuses.ts';

const YELLOW = 'YELLOW';
const status = (id: string) => ({ id, name: id, category: 'ACTIVE', color: YELLOW, isBacklog: false, issueCount: 0 });

test('reorders statuses in the settings and board caches, keeping loaded issues', () => {
  const client = new QueryClient();
  const prefix = 'BLDR';
  const settings = { id: 'p1', statuses: [status('a'), status('b'), status('c')] } as unknown as ProjectSettings;
  const boardStatuses = ['a', 'b', 'c'].map((id, index) => ({
    ...status(id),
    issues: { issues: [{ id: `BLDR-${(index + 1).toString()}` }], next: null },
  }));
  const board = { statuses: boardStatuses } as unknown as NonNullable<ProjectIssuesQuery['project']>;
  client.setQueryData([...PROJECTS_KEY, prefix, 'settings'], settings);
  client.setQueryData([...PROJECTS_KEY, prefix, 'issues'], board);
  reorderStatusesInCache(client, prefix, [status('c'), status('a'), status('b')]);
  const nextSettings = client.getQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings']);
  expect(nextSettings?.statuses.map(({ id }) => id)).toEqual(['c', 'a', 'b']);
  const nextBoard = client.getQueryData<NonNullable<ProjectIssuesQuery['project']>>([...PROJECTS_KEY, prefix, 'issues']);
  expect(nextBoard?.statuses.map(({ id }) => id)).toEqual(['c', 'a', 'b']);
  expect(nextBoard?.statuses.find(({ id }) => id === 'a')?.issues.issues.map(({ id }) => id)).toEqual(['BLDR-1']);
});

test('keeps a status that arrived meanwhile in its place, with its loaded issues', () => {
  const client = new QueryClient();
  const prefix = 'BLDR';
  const settings = { id: 'p1', statuses: [status('a'), status('b'), status('new'), status('c')] } as unknown as ProjectSettings;
  const boardStatuses = ['a', 'b', 'new', 'c'].map((id) => ({
    ...status(id),
    issues: { issues: [{ id: `BLDR-${id}` }], next: null },
  }));
  const board = { statuses: boardStatuses } as unknown as NonNullable<ProjectIssuesQuery['project']>;
  client.setQueryData([...PROJECTS_KEY, prefix, 'settings'], settings);
  client.setQueryData([...PROJECTS_KEY, prefix, 'issues'], board);
  reorderStatusesInCache(client, prefix, [status('c'), status('a'), status('b')]);
  const nextSettings = client.getQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings']);
  expect(nextSettings?.statuses.map(({ id }) => id)).toEqual(['c', 'a', 'new', 'b']);
  const nextBoard = client.getQueryData<NonNullable<ProjectIssuesQuery['project']>>([...PROJECTS_KEY, prefix, 'issues']);
  expect(nextBoard?.statuses.map(({ id }) => id)).toEqual(['c', 'a', 'new', 'b']);
  expect(nextBoard?.statuses.find(({ id }) => id === 'new')?.issues.issues.map(({ id }) => id)).toEqual(['BLDR-new']);
});
