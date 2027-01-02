import { QueryClient } from '@tanstack/react-query';
import { expect, test, vi } from 'vitest';
import type { Api } from './api.ts';
import { changeIssueDescription } from './issue.ts';
import { PROJECTS_KEY } from './projects.ts';

test('cancels an in-flight issue refetch before it can overwrite the saved description', async () => {
  const client = new QueryClient();
  const key = [...PROJECTS_KEY, 'BLDR', 'issue', 'BLDR-1'];
  const color = 'BLUE';
  const oldIssue = {
    id: 'BLDR-1',
    title: 'Push',
    description: 'Before',
    descriptionVersion: 1,
    priority: 'NONE',
    assignee: null,
    status: { name: 'To do', color, category: 'NOT_STARTED' },
  };
  const savedIssue = { ...oldIssue, description: 'After', descriptionVersion: 2 };
  let started = false;
  const stale = Promise.withResolvers<typeof oldIssue>();
  const refetch = client
    .query({
      queryKey: key,
      queryFn: () => {
        started = true;
        return stale.promise;
      },
    })
    .catch(() => undefined);
  expect(started).toBe(true);

  const api = { query: vi.fn().mockResolvedValue({ changeIssue: savedIssue }) } as unknown as Api;
  await changeIssueDescription(api, client, 'BLDR-1', 'After', 1);
  expect(client.getQueryData(key)).toEqual(savedIssue);

  stale.resolve(oldIssue);
  await refetch;
  await new Promise((resolve) => setTimeout(resolve, 10));
  expect(client.getQueryData(key)).toEqual(savedIssue);
});
