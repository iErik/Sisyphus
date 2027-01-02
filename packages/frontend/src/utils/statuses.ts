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
const settingsKey = (prefix: string) => [...PROJECTS_KEY, prefix, 'settings'];

/** Updates the statuses in settings and on the board together, keeping each board status's loaded issues. */
function updateStatusCaches(
  queryClient: QueryClient,
  prefix: string,
  change: {
    settings: (statuses: Status[]) => Status[];
    issues: (statuses: ProjectIssues['statuses']) => ProjectIssues['statuses'];
  },
): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectSettings>(settingsKey(prefix), (old) => old && { ...old, statuses: change.settings(old.statuses) });
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => old && { ...old, statuses: change.issues(old.statuses) });
  });
}

/** Adds the status to the settings and to the board's cached statuses, last in its category. */
export function addStatusToCache(queryClient: QueryClient, prefix: string, status: Status): void {
  updateStatusCaches(queryClient, prefix, {
    settings: (old) => insertLastInCategory(old, status),
    issues: (old) => insertLastInCategory(old, { ...status, issues: { issues: [], next: null } }),
  });
  void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
}

/** Shows a changed status in the settings and on the board, keeping its loaded issues. */
export function changeStatusInCache(queryClient: QueryClient, prefix: string, status: Status): void {
  const change = <T extends { id: string }>(statuses: T[]) => statuses.map((one) => (one.id === status.id ? { ...one, ...status } : one));
  updateStatusCaches(queryClient, prefix, { settings: change, issues: change });
  void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
}

/**
 * Shows a new status order in the settings and on the board, keeping the loaded issues of each status
 * and leaving any status that arrived meanwhile in its place. The caller invalidates when it settles.
 */
export function reorderStatusesInCache(queryClient: QueryClient, prefix: string, ordered: readonly { id: string }[]): void {
  const reorder = <T extends { id: string }>(current: T[]): T[] => {
    const desired = new Set(ordered.map(({ id }) => id));
    const byId = new Map(current.map((item) => [item.id, item]));
    const orderedItems = ordered.flatMap(({ id }) => {
      const item = byId.get(id);
      return item ? [item] : [];
    });
    let next = 0;
    return current.map((item) => (desired.has(item.id) ? (orderedItems[next++] ?? item) : item));
  };
  updateStatusCaches(queryClient, prefix, { settings: reorder, issues: reorder });
}

function insertLastInCategory<T extends { category: StatusCategory }>(statuses: T[], added: T): T[] {
  const rank = STATUS_CATEGORIES.indexOf(added.category);
  let at = -1;
  statuses.forEach((status, index) => {
    if (STATUS_CATEGORIES.indexOf(status.category) <= rank) at = index;
  });
  return [...statuses.slice(0, at + 1), added, ...statuses.slice(at + 1)];
}
