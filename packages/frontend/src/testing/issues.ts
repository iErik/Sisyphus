import type { MoreIssuesQueryVariables } from '../graphql/graphql.ts';
import type { ListedIssue, StatusWithIssues } from '../utils/issues.ts';

/** A status with this many issues, of which the server gives a few at a time. */
export interface FakeStatus extends Omit<StatusWithIssues, 'issueCount' | 'issues'> {
  issues: ListedIssue[];
}

const PART_SIZE = 3;

export const status = (name: string, category: FakeStatus['category'], issues: ListedIssue[] = []): FakeStatus => {
  const color = 'BLUE';
  return { id: name, name, category, color, issues };
};

/** Issues with these numbers. */
export const issues = (...numbers: number[]): ListedIssue[] =>
  numbers.map((number) => ({
    id: ['BLDR', number].join('-'),
    title: `Push ${String(number)}`,
    priority: 'NONE',
    canDelete: true,
    assignee: null,
  }));

/** One part of a status, as the server gives it. `next` is where the following part starts. */
export function partOf({ issues: all, ...status }: FakeStatus, after?: MoreIssuesQueryVariables['after'], first = PART_SIZE) {
  const start = Number(after ?? 0);
  const end = start + first;
  const part = { issues: all.slice(start, end), next: end < all.length ? String(end) : null };
  return { ...status, issueCount: all.length, issues: part };
}
