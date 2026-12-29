import { isIssuePrefix } from '@sisyphus/shared';
import { notifyManager, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { ProjectIssuesQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi, type Api } from './api.ts';
import { PROJECTS_KEY } from './projects.ts';

// What the list and the board show of each issue. The queries below use it by its name.
graphql(`
  fragment IssuePart on IssuePart {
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
`);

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
          ...IssuePart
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
        ...IssuePart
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

/**
 * Loads the next issues of a status, and adds them to the others. `start` does it once, however often
 * someone asks. Its variables say how many issues there were before.
 */
export function useMoreIssues(prefix: string, { id, issues }: StatusWithIssues) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { queryKey } = issuesQuery(api, prefix);
  const mutationKey = ['more-issues', id];
  const find = () => queryClient.getQueryData(queryKey)?.statuses.find((status) => status.id === id);

  const mutation = useMutation({
    mutationKey,
    mutationFn: async (before: number) => {
      let status = find();
      let longer = status;
      while (status) {
        longer = await loadUntil(api, status, before + 1);
        const latest = find();
        if (latest === status) break;
        // A refresh finished meanwhile. What it brought is newer than what these were added to.
        status = latest;
      }
      if (!longer) return;
      const added = longer;
      queryClient.setQueryData(
        queryKey,
        (old) => old && { ...old, statuses: old.statuses.map((one) => (one.id === id ? added : one)) },
      );
      // A refresh that is still on its way would only bring back the shorter one, so it starts again.
      if (queryClient.isFetching({ queryKey }) > 0) void queryClient.invalidateQueries({ queryKey });
      // Succeeds only once the page shows them, because it then moves the focus there.
      await new Promise<void>((resolve) => {
        notifyManager.schedule(resolve);
      });
    },
  });
  return {
    ...mutation,
    start: () => {
      if (queryClient.isMutating({ mutationKey }) === 0) mutation.mutate(issues.issues.length);
    },
  };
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

const TITLE_LOOKS: Partial<Record<StatusWithIssues['category'], string>> = {
  DONE: 'text-muted',
  CANCELED: 'text-muted line-through',
};

/** How the title of an issue looks wherever it's listed, because any status can have any color. */
export const titleLookOf = (category: StatusWithIssues['category']) => TITLE_LOOKS[category] ?? '';
