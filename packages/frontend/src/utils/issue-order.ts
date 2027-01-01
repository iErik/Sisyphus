import type { StatusWithIssues } from './issues.ts';
import { groupsOf } from './issues.ts';
import type { ProjectView } from './project-view.ts';

/**
 * The issues of a view, in the order that the view shows them: down each column of the board and
 * then on to the next, or down the list with its collapsed groups skipped.
 */
export function issueOrder(
  statuses: StatusWithIssues[],
  view: ProjectView,
  isCollapsed: (status: StatusWithIssues) => boolean,
): string[] {
  const shown = view === 'board' ? statuses : groupsOf(statuses).filter((status) => !isCollapsed(status));
  return shown.flatMap((status) => status.issues.issues.map((issue) => issue.id));
}

/** The issue before or after one in the order, if either exists. */
export function neighborOf(
  order: string[],
  id: string | undefined,
  step: -1 | 1,
): string | undefined {
  if (id === undefined) return undefined;
  const index = order.indexOf(id);
  return index === -1 ? undefined : order[index + step];
}
