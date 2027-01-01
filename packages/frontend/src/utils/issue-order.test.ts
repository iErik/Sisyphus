import { expect, test } from 'vitest';
import { issues, status } from '../testing/issues.ts';
import type { StatusWithIssues } from './issues.ts';
import { issueOrder, neighborOf } from './issue-order.ts';

function full(name: string, category: StatusWithIssues['category'], ...numbers: number[]): StatusWithIssues {
  const list = issues(...numbers);
  return { ...status(name, category, list), issueCount: list.length, issues: { issues: list, next: null } };
}

const STATUSES = [
  full('Backlog', 'NOT_STARTED', 1),
  full('To do', 'NOT_STARTED', 2, 3),
  full('Doing', 'ACTIVE', 4),
  full('Done', 'DONE', 5),
  full('Canceled', 'CANCELED', 6),
];

test('follows the board down each column and on to the next', () => {
  expect(issueOrder(STATUSES, 'board', () => true)).toEqual(['BLDR-1', 'BLDR-2', 'BLDR-3', 'BLDR-4', 'BLDR-5', 'BLDR-6']);
});

test('follows the list in its group order, skipping collapsed groups', () => {
  const isCollapsed = ({ category }: StatusWithIssues) => category === 'DONE' || category === 'CANCELED';
  expect(issueOrder(STATUSES, 'list', isCollapsed)).toEqual(['BLDR-4', 'BLDR-2', 'BLDR-3', 'BLDR-1']);
  expect(issueOrder(STATUSES, 'list', (group) => group.name === 'To do')).toEqual(['BLDR-4', 'BLDR-1', 'BLDR-5', 'BLDR-6']);
});

test('finds the neighbors of an issue, and none outside the order', () => {
  const order = ['BLDR-1', 'BLDR-2', 'BLDR-3'];
  expect(neighborOf(order, 'BLDR-2', -1)).toBe('BLDR-1');
  expect(neighborOf(order, 'BLDR-2', 1)).toBe('BLDR-3');
  expect(neighborOf(order, 'BLDR-1', -1)).toBeUndefined();
  expect(neighborOf(order, 'BLDR-3', 1)).toBeUndefined();
  expect(neighborOf(order, 'BLDR-9', 1)).toBeUndefined();
  expect(neighborOf(order, undefined, 1)).toBeUndefined();
});
