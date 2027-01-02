import { notifyManager, type QueryClient } from '@tanstack/react-query';
import type { ChangeIssueMutation, Priority, StatusCategory } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';
import { issueKeyFor, type Issue } from './issue.ts';
import { issuesKeyFor, type ListedIssue, type ProjectIssues } from './issues.ts';
import { PROJECTS_KEY, type Project } from './projects.ts';

const ChangeIssue = graphql(`
  mutation ChangeIssue($id: ID!, $status: ID, $priority: Priority, $assignee: String) {
    changeIssue(id: $id, status: $status, priority: $priority, assignee: $assignee) {
      id
      title
      priority
      canDelete
      assignee {
        name
        email
      }
      status {
        id
        name
        color
        category
      }
    }
  }
`);

/** One property change to an issue. */
export type IssueChange = { status: string } | { priority: Priority } | { assignee: string | null };

type SavedIssue = ChangeIssueMutation['changeIssue'];

/** Saves one property change, then shows what the server answered in every cache that holds the issue. */
export async function changeIssue(
  queryClient: QueryClient,
  api: Api,
  prefix: string,
  id: string,
  change: IssueChange,
): Promise<void> {
  const { changeIssue: saved } = await api.query(ChangeIssue, { id, ...change });
  await applyIssueChange(queryClient, prefix, saved);
}

/** Puts the server's answer into the issue, the list and board, the status counts and the project's open count. */
export async function applyIssueChange(queryClient: QueryClient, prefix: string, saved: SavedIssue): Promise<void> {
  const issueKey = issueKeyFor(prefix, saved.id);
  const issuesKey = issuesKeyFor(prefix);
  const oldIssue = queryClient.getQueryData<Issue>(issueKey);
  const oldIssues = queryClient.getQueryData<ProjectIssues>(issuesKey);
  const listedIn = oldIssues?.statuses.find((status) => status.issues.issues.some((issue) => issue.id === saved.id));
  const previousStatusId = oldIssue?.status.id ?? listedIn?.id;
  const previousCategory = oldIssue?.status.category ?? listedIn?.category;
  const statusChanged = previousStatusId !== undefined && previousStatusId !== saved.status.id;
  const item: ListedIssue = {
    id: saved.id,
    title: saved.title,
    priority: saved.priority,
    canDelete: saved.canDelete,
    assignee: saved.assignee,
  };
  const previousOpen = previousCategory !== undefined && isOpen(previousCategory);
  const nowOpen = isOpen(saved.status.category);
  const openDelta = statusChanged && previousCategory !== undefined ? Number(nowOpen) - Number(previousOpen) : 0;
  const projectKey = [...PROJECTS_KEY, prefix];
  const oldProject = queryClient.getQueryData<Project>(projectKey);
  const oldProjects = queryClient.getQueryData<Project[]>(PROJECTS_KEY);

  await queryClient.cancelQueries({ queryKey: issueKey });
  await queryClient.cancelQueries({ queryKey: issuesKey });
  if (openDelta !== 0) await queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  notifyManager.batch(() => {
    queryClient.setQueryData<Issue>(issueKey, (old) => old && {
      ...old,
      title: saved.title,
      priority: saved.priority,
      assignee: saved.assignee,
      status: saved.status,
    });
    queryClient.setQueryData<ProjectIssues>(issuesKey, (old) => old && applyListedChange(old, item, statusChanged ? previousStatusId : undefined, statusChanged ? saved.status.id : undefined));
    if (openDelta !== 0) applyOpenCount(queryClient, prefix, oldProject?.id ?? oldIssues?.id, openDelta);
  });
  // Canceling an initial fetch leaves it without data, so ask again for whatever was not cached yet.
  if (!oldIssue) void queryClient.invalidateQueries({ queryKey: issueKey });
  if (!oldIssues) void queryClient.invalidateQueries({ queryKey: issuesKey });
  if (openDelta !== 0) {
    if (!oldProject) void queryClient.invalidateQueries({ queryKey: projectKey });
    if (!oldProjects) void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true });
  }
}

function applyListedChange(
  old: ProjectIssues,
  item: ListedIssue,
  previousStatusId: string | undefined,
  newStatusId: string | undefined,
): ProjectIssues {
  const statuses = old.statuses.map((status) => {
    if (newStatusId !== undefined && status.id === newStatusId) {
      const other = status.issues.issues.filter((issue) => issue.id !== item.id);
      return { ...status, issueCount: status.issueCount + 1, issues: { ...status.issues, issues: [item, ...other] } };
    }
    if (newStatusId !== undefined && status.id === previousStatusId) {
      const other = status.issues.issues.filter((issue) => issue.id !== item.id);
      return { ...status, issueCount: Math.max(0, status.issueCount - 1), issues: { ...status.issues, issues: other } };
    }
    const issues = status.issues.issues.map((issue) => (issue.id === item.id ? { ...issue, ...item } : issue));
    if (issues.some((issue, index) => issue !== status.issues.issues[index])) {
      return { ...status, issues: { ...status.issues, issues } };
    }
    return status;
  });
  return { ...old, statuses };
}

function applyOpenCount(queryClient: QueryClient, prefix: string, projectId: string | undefined, delta: number): void {
  const change = (one: Project) => ({ ...one, openIssueCount: Math.max(0, one.openIssueCount + delta) });
  queryClient.setQueryData<Project>([...PROJECTS_KEY, prefix], (old) => old && change(old));
  queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((one) => (
    (projectId ? one.id === projectId : one.prefix === prefix.toUpperCase()) ? change(one) : one
  )));
}

const isOpen = (category: StatusCategory) => category === 'NOT_STARTED' || category === 'ACTIVE';
