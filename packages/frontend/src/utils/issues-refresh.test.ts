import { QueryClient } from '@tanstack/react-query';
import { expect, test, vi } from 'vitest';
import type { ListedIssue, StatusWithIssues } from './issues.ts';
import { issuesQuery } from './issues.ts';
import { RequestError, type Api } from './api.ts';

const allIssues = (amount: number): ListedIssue[] =>
  Array.from({ length: amount }, (_, index) => ({
    id: `BLDR-${(index + 1).toString()}`,
    title: `Push ${(index + 1).toString()}`,
    priority: 'NONE',
    canDelete: true,
    assignee: null,
  }));

interface Call {
  name: string;
  after?: string | null;
  first?: number | null;
}

interface Answer {
  issues: ListedIssue[];
  next: string | null;
}

const part = (all: ListedIssue[], after: string | null | undefined, first: number): Answer => {
  const start = Number(after ?? 0);
  const end = start + first;
  return { issues: all.slice(start, end), next: end < all.length ? String(end) : null };
};

const STATUS_COLOR = 'BLUE';

async function refresh({
  total,
  loaded,
  orderChangedOnce = false,
}: {
  total: number;
  loaded: number;
  orderChangedOnce?: boolean;
}) {
  const all = allIssues(total);
  const calls: Call[] = [];
  let failedOnce = false;
  const query = vi.fn((document: { toString: () => string }, variables: Record<string, unknown>) => {
    const text = document.toString();
    if (text.includes('query ProjectIssues')) {
      calls.push({ name: 'ProjectIssues' });
      return {
        project: {
          id: 'BLDR',
          statuses: [{ id: 'backlog', name: 'Backlog', category: 'NOT_STARTED', color: STATUS_COLOR, issueCount: total, issues: part(all, null, 50) }],
        },
      };
    }
    const { after, first } = variables as { after?: string | null; first?: number };
    calls.push({ name: 'MoreIssues', after, first });
    if (orderChangedOnce && !failedOnce && after === '50') {
      failedOnce = true;
      throw new RequestError('refused', 'The order of these issues changed.', { code: 'ORDER_CHANGED' });
    }
    const answer = part(all, after, first ?? 50);
    return { status: { issueCount: total, issues: answer } };
  });
  const api = { address: 'https://sisyphus.test', query } as unknown as Api;
  const client = new QueryClient();
  const options = issuesQuery(api, 'BLDR');
  const status: StatusWithIssues = {
    id: 'backlog',
    name: 'Backlog',
    category: 'NOT_STARTED',
    color: STATUS_COLOR,
    issueCount: total,
    issues: { issues: all.slice(0, loaded), next: null },
  };
  client.setQueryData(options.queryKey, { id: 'BLDR', statuses: [status] });
  const data = await client.query({ ...options, staleTime: 0 });
  return { data, calls };
}

test('refreshing 3,000 loaded issues asks for chunks of at most 500 and keeps exactly 3,000', async () => {
  const { data, calls } = await refresh({ total: 3000, loaded: 3000 });
  expect(calls).toEqual([
    { name: 'ProjectIssues' },
    { name: 'MoreIssues', after: '50', first: 500 },
    { name: 'MoreIssues', after: '550', first: 500 },
    { name: 'MoreIssues', after: '1050', first: 500 },
    { name: 'MoreIssues', after: '1550', first: 500 },
    { name: 'MoreIssues', after: '2050', first: 500 },
    { name: 'MoreIssues', after: '2550', first: 450 },
  ]);
  const issues = data.statuses[0]?.issues.issues ?? [];
  expect(issues).toHaveLength(3000);
  expect(issues[0]?.id).toBe('BLDR-1');
  expect(issues.at(-1)?.id).toBe('BLDR-3000');
});

test.each([
  [60, [{ after: '50', first: 10 }]],
  [100, [{ after: '50', first: 50 }]],
])('refreshing %i loaded issues asks only for what is missing', async (loaded, expected) => {
  const { data, calls } = await refresh({ total: loaded, loaded });
  expect(calls.map(({ name, after, first }) => (name === 'ProjectIssues' ? name : { after, first }))).toEqual(['ProjectIssues', ...expected]);
  expect(data.statuses[0]?.issues.issues).toHaveLength(loaded);
});

test('restarting after ORDER_CHANGED during a refresh uses the capped large part', async () => {
  const { data, calls } = await refresh({ total: 200, loaded: 100, orderChangedOnce: true });
  expect(calls.filter(({ name }) => name === 'MoreIssues')).toEqual([
    { name: 'MoreIssues', after: '50', first: 50 },
    { name: 'MoreIssues', after: null, first: 100 },
  ]);
  expect(data.statuses[0]?.issues.issues).toHaveLength(100);
  expect(data.statuses[0]?.issues.issues[0]?.id).toBe('BLDR-1');
});
