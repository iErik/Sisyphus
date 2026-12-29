import { isIssuePrefix } from '@sisyphus/shared';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProjectIssuesQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi, type Api } from './api.ts';
import { PROJECTS_KEY } from './projects.ts';

const ProjectIssues = graphql(`
  query ProjectIssues($prefix: String!) {
    project(prefix: $prefix) {
      id
      statuses {
        id
        name
        category
        color
        issueCount
        issues {
          issues {
            id
            title
            priority
            assignee {
              name
              email
            }
          }
          next
        }
      }
    }
  }
`);

const MoreIssues = graphql(`
  query MoreIssues($status: ID!, $after: String) {
    status(id: $status) {
      issueCount
      issues(after: $after) {
        issues {
          id
          title
          priority
          assignee {
            name
            email
          }
        }
        next
      }
    }
  }
`);

type ProjectIssues = ProjectIssuesQuery['project'];
/** A status with its first issues, or as many as someone loaded. */
export type StatusWithIssues = ProjectIssues['statuses'][number];
export type ListedIssue = StatusWithIssues['issues']['issues'][number];

/** How often to start over while the order keeps changing. */
const MAX_TRIES = 3;

/**
 * The statuses of a project in the board's order, with their issues. After "Show more", a refresh loads
 * as many as before, so that nothing disappears while someone reads.
 */
export function issuesQuery(api: Api, prefix: string) {
  return queryOptions({
    queryKey: [...PROJECTS_KEY, prefix, 'issues'],
    // `useProject` says that there's no such project.
    enabled: isIssuePrefix(prefix),
    queryFn: async ({ client, queryKey, signal }): Promise<ProjectIssues> => {
      const { project } = await api.query(ProjectIssues, { prefix }, signal);
      const before = client.getQueryData<ProjectIssues>(queryKey)?.statuses ?? [];
      const statuses = project.statuses.map((status) => {
        const loaded = before.find(({ id }) => id === status.id)?.issues.issues.length ?? 0;
        return loadUntil(api, status, loaded, signal);
      });
      return { ...project, statuses: await Promise.all(statuses) };
    },
  });
}

/** Loads the next issues of a status, and adds them to the others. */
export function useMoreIssues(prefix: string, status: StatusWithIssues) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { queryKey } = issuesQuery(api, prefix);
  return useMutation({
    mutationFn: async () => {
      const longer = await loadUntil(api, status, status.issues.issues.length + 1);
      // A refresh that is still on its way would only bring back the shorter one.
      await queryClient.cancelQueries({ queryKey });
      queryClient.setQueryData(
        queryKey,
        (old) => old && { ...old, statuses: old.statuses.map((one) => (one.id === status.id ? longer : one)) },
      );
    },
  });
}

/**
 * Loads more of a status until it has at least this many issues, or all of them. Starts over if their
 * order changed meanwhile, because one could then be missing or show up twice.
 */
async function loadUntil(
  api: Api,
  status: StatusWithIssues,
  wanted: number,
  signal?: AbortSignal,
): Promise<StatusWithIssues> {
  let { issueCount } = status;
  let { issues, next } = status.issues;
  let tries = 1;
  while (next !== null && issues.length < wanted) {
    try {
      const after: string = next;
      const more = await loadPart(after);
      issues = [...issues, ...more.issues.issues];
      ({ issueCount } = more);
      ({ next } = more.issues);
    } catch (error) {
      const isChanged = error instanceof RequestError && error.code === 'ORDER_CHANGED';
      if (!isChanged || tries === MAX_TRIES) throw error;
      tries += 1;
      const start = await loadPart(null);
      ({ issueCount } = start);
      ({ issues, next } = start.issues);
    }
  }
  return { ...status, issueCount, issues: { issues, next } };

  async function loadPart(after: string | null) {
    return (await api.query(MoreIssues, { status: status.id, after }, signal)).status;
  }
}

const CATEGORY_ORDER: StatusWithIssues['category'][] = ['ACTIVE', 'NOT_STARTED', 'DONE', 'CANCELED'];

/** The statuses that have issues, in the order of a list. What comes next is above what comes later. */
export function groupsOf(statuses: StatusWithIssues[]): StatusWithIssues[] {
  return CATEGORY_ORDER.flatMap((category) => {
    const found = statuses.filter((status) => status.category === category && status.issueCount > 0);
    // So that To do is above Backlog.
    return category === 'NOT_STARTED' ? found.reverse() : found;
  });
}
