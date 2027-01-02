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

export const DeleteStatus = graphql(`
  mutation DeleteStatus($id: ID!, $moveTo: ID, $expectedIssues: Int) {
    deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {
      ...StatusFields
    }
  }
`);

export type Status = StatusFieldsFragment;

/** Same for every window and mutation that deletes a status of the project. */
export function deleteStatusKey(projectId: string): string[] {
  return ['delete-status', projectId];
}

export const STATUS_CATEGORIES = ['NOT_STARTED', 'ACTIVE', 'DONE', 'CANCELED'] as const satisfies StatusCategory[];

export const STATUS_CATEGORY_NAMES: Record<StatusCategory, string> = { NOT_STARTED: 'Not started', ACTIVE: 'Active', DONE: 'Done', CANCELED: 'Canceled' };

export const STATUS_COLORS = ['GRAY', 'BLUE', 'GREEN', 'YELLOW', 'ORANGE', 'PINK', 'PURPLE', 'RED'] as const satisfies StatusColor[];

/** What people call a status color. */
export const nameStatusColor = (color: StatusColor) => color.charAt(0) + color.slice(1).toLowerCase();

export const DEFAULT_STATUS_COLORS: Record<StatusCategory, StatusColor> = { NOT_STARTED: 'GRAY', ACTIVE: 'YELLOW', DONE: 'GREEN', CANCELED: 'RED' };

const issueNumber = new Intl.NumberFormat('en');

/** Just the number of issues, such as `1,234`, for labels that supply their own words. */
export const formatIssueNumber = (count: number) => issueNumber.format(count);

/** How many issues, such as `3 issues`. */
export const formatIssueCount = (count: number) => `${formatIssueNumber(count)} ${count === 1 ? 'issue' : 'issues'}`;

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

/** Removes a deleted status, giving its issues to `targetId` or removing them too. */
export function deleteStatusInCache(queryClient: QueryClient, prefix: string, status: Pick<Status, 'id' | 'issueCount'>, targetId?: string): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  const changeSettings = (old: ProjectSettings): ProjectSettings => {
    const statuses = old.statuses.flatMap((one) => {
      if (one.id === status.id) return [];
      return one.id === targetId ? [{ ...one, issueCount: one.issueCount + status.issueCount }] : [one];
    });
    return {
      ...old,
      statuses,
      hasIssues: statuses.some((one) => one.issueCount > 0),
      openIssueCount: statuses.filter((one) => one.category === 'NOT_STARTED' || one.category === 'ACTIVE').reduce((sum, one) => sum + one.issueCount, 0),
    };
  };
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings'], (old) => old && changeSettings(old));
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => {
      if (!old) return old;
      const removed = old.statuses.find((one) => one.id === status.id);
      const statuses = old.statuses.flatMap((one) => {
        if (one.id === status.id) return [];
        if (one.id !== targetId || !removed) return [one];
        if (one.issues.next !== null) return [{ ...one, issueCount: one.issueCount + removed.issueCount }];
        if (removed.issues.next !== null) return [one];
        return [{
          ...one,
          issueCount: one.issueCount + removed.issueCount,
          issues: { issues: [...one.issues.issues, ...removed.issues.issues], next: null },
        }];
      });
      return { ...old, statuses };
    });
  });
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}

function insertLastInCategory<T extends { category: StatusCategory }>(statuses: T[], added: T): T[] {
  const rank = STATUS_CATEGORIES.indexOf(added.category);
  let at = -1;
  statuses.forEach((status, index) => {
    if (STATUS_CATEGORIES.indexOf(status.category) <= rank) at = index;
  });
  return [...statuses.slice(0, at + 1), added, ...statuses.slice(at + 1)];
}
