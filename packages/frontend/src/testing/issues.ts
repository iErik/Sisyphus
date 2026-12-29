import type { ListedIssue, StatusWithIssues } from '../utils/issues.ts';

/** A status with all of its issues. */
export interface FakeStatus extends Omit<StatusWithIssues, 'issueCount' | 'issues'> {
  issues: ListedIssue[];
}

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
    assignee: null,
  }));

/** A status as the server gives it. */
export const answerOf = ({ issues, ...status }: FakeStatus): StatusWithIssues => ({
  ...status,
  issueCount: issues.length,
  issues: { issues },
});
