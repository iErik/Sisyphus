import { notifyManager, type QueryClient } from '@tanstack/react-query';
import type { ProjectIssuesQuery, StatusCategory, StatusColor, StatusFieldsFragment } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { PROJECTS_KEY, type ProjectSettings } from './projects.ts';

// What a status shows in project settings and what the mutations give back.
graphql(`fragment StatusFields on Status { id name category color isBacklog issueCount }`);

export const AddStatus = graphql(`
  mutation AddStatus($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {
    addStatus(projectId: $projectId, category: $category, name: $name, color: $color) {
      ...StatusFields
    }
  }
`);

export const ChangeStatus = graphql(`
  mutation ChangeStatus($id: ID!, $name: String, $color: StatusColor) {
    changeStatus(id: $id, name: $name, color: $color) {
      ...StatusFields
    }
  }
`);

export const MoveStatus = graphql(`
  mutation MoveStatus($id: ID!, $below: ID) {
    moveStatus(id: $id, below: $below) {
      ...StatusFields
    }
  }
`);

export type Status = StatusFieldsFragment;

export const STATUS_CATEGORIES = ['NOT_STARTED', 'ACTIVE', 'DONE', 'CANCELED'] as const satisfies StatusCategory[];

export const STATUS_CATEGORY_NAMES: Record<StatusCategory, string> = { NOT_STARTED: 'Not started', ACTIVE: 'Active', DONE: 'Done', CANCELED: 'Canceled' };

export const STATUS_COLORS = ['GRAY', 'BLUE', 'GREEN', 'YELLOW', 'ORANGE', 'PINK', 'PURPLE', 'RED'] as const satisfies StatusColor[];

/** What people call a status color. */
export const nameStatusColor = (color: StatusColor) => color.charAt(0) + color.slice(1).toLowerCase();

export const DEFAULT_STATUS_COLORS: Record<StatusCategory, StatusColor> = { NOT_STARTED: 'GRAY', ACTIVE: 'YELLOW', DONE: 'GREEN', CANCELED: 'RED' };

type ProjectIssues = NonNullable<ProjectIssuesQuery['project']>;

/** Adds the status to the settings and to the board's cached statuses, last in its category. */
export function addStatusToCache(queryClient: QueryClient, prefix: string, status: Status): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings'], (old) => old && { ...old, statuses: insertLastInCategory(old.statuses, status) });
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => old && { ...old, statuses: insertLastInCategory(old.statuses, { ...status, issues: { issues: [], next: null } }) });
  });
  void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
}

/** Shows a changed status in the settings and on the board, keeping its loaded issues. */
export function changeStatusInCache(queryClient: QueryClient, prefix: string, status: Status): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  const change = <T extends { id: string }>(statuses: T[]) => statuses.map((one) => (one.id === status.id ? { ...one, ...status } : one));
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings'], (old) => old && { ...old, statuses: change(old.statuses) });
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => old && { ...old, statuses: change(old.statuses) });
  });
  void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
}

/**
 * Shows a new status order in the settings and on the board, keeping the loaded issues of each status.
 * Pass `invalidate = false` while a move is in flight, and invalidate once it settles.
 */
export function reorderStatusesInCache(
  queryClient: QueryClient,
  prefix: string,
  ordered: readonly { id: string }[],
  invalidate = true,
): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  const reorder = <T extends { id: string }>(current: T[]): T[] => {
    const byId = new Map(current.map((item) => [item.id, item]));
    const next = ordered.flatMap(({ id }) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
    const known = new Set(ordered.map(({ id }) => id));
    return [...next, ...current.filter(({ id }) => !known.has(id))];
  };
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings'], (old) => old && { ...old, statuses: reorder(old.statuses) });
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => old && { ...old, statuses: reorder(old.statuses) });
  });
  if (invalidate) void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
}

function insertLastInCategory<T extends { category: StatusCategory }>(statuses: T[], added: T): T[] {
  const rank = STATUS_CATEGORIES.indexOf(added.category);
  let at = -1;
  statuses.forEach((status, index) => {
    if (STATUS_CATEGORIES.indexOf(status.category) <= rank) at = index;
  });
  return [...statuses.slice(0, at + 1), added, ...statuses.slice(at + 1)];
}
