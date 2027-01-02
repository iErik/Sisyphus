import { isIssuePrefix } from '@sisyphus/shared';
import { notifyManager, queryOptions, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
const keyFor = (prefix: string) => [...PROJECTS_KEY, prefix, 'issues'];

/**
 * The statuses of a project in the board's order, with their issues. After more were loaded, a refresh loads
 * as many as before, so that nothing disappears while someone reads.
 */
export function issuesQuery(api: Api, prefix: string) {
  return queryOptions({
    queryKey: keyFor(prefix),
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

/** How many issues a status had before a load and after it. */
export interface LoadedMore { before: number; after: number }
export interface LoadMoreState { isLoading: boolean; error: Error | null }
/** Loads the next issues of each status, and tells how each load is going. */
export interface LoadMoreControl {
  stateOf: (statusId: string) => LoadMoreState;
  /** Loads the next issues of a status once, however often someone asks. Missing when there is nothing to load. */
  load: (statusId: string) => Promise<LoadedMore | undefined>;
  clearError: (statusId: string) => void;
}
const NOT_LOADING: LoadMoreState = { isLoading: false, error: null };
export const LoadMoreContext = createContext<LoadMoreControl | undefined>(undefined);
export function useLoadMore(): LoadMoreControl {
  const control = use(LoadMoreContext);
  if (!control) throw new Error('useLoadMore needs a LoadMoreContext around it');
  return control;
}

/** One controller for the board, list and large window: which status is loading and what failed. */
export function useLoadMoreLoader(prefix: string): LoadMoreControl {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => keyFor(prefix), [prefix]);
  const [store, setStore] = useState<{ prefix: string; values: Record<string, LoadMoreState> }>({ prefix, values: {} });
  if (store.prefix !== prefix) setStore({ prefix, values: {} });
  const inFlight = useRef(new Map<string, Promise<LoadedMore | undefined>>());
  useEffect(() => {
    const start = `${prefix}\0`;
    const values = Object.fromEntries([...inFlight.current].filter(([key]) => key.startsWith(start)).map(([key]) => [key.slice(start.length), { isLoading: true, error: null }]));
    if (Object.keys(values).length) setStore((last) => (last.prefix === prefix ? { ...last, values: { ...values, ...last.values } } : last));
  }, [prefix]);
  const find = useCallback((statusId: string) => queryClient.getQueryData<ProjectIssues>(queryKey)?.statuses.find(({ id }) => id === statusId), [queryClient, queryKey]);
  const update = useCallback((statusId: string, change: Partial<LoadMoreState>) => {
    setStore((last) => {
      if (last.prefix !== prefix) return last;
      const before = last.values[statusId] ?? NOT_LOADING;
      const after = { ...before, ...change };
      const same = after.isLoading === before.isLoading && after.error === before.error;
      return same ? last : { ...last, values: { ...last.values, [statusId]: after } };
    });
  }, [prefix]);

  const load = useCallback(
    (statusId: string): Promise<LoadedMore | undefined> => {
      const key = `${prefix}\0${statusId}`;
      const pending = inFlight.current.get(key);
      if (pending) { update(statusId, { isLoading: true }); return pending; }
      const first = find(statusId);
      if (!first || first.issues.next === null) return Promise.resolve(undefined);
      const before = first.issues.issues.length;
      update(statusId, { isLoading: true });
      const run = (async () => {
        try {
          let status = find(statusId);
          let longer = status;
          while (status) {
            longer = await loadUntil(api, status, before + 1);
            const latest = find(statusId);
            if (!latest) { longer = undefined; break; }
            if (latest === status) break;
            // A refresh finished meanwhile. What it brought is newer than what these were added to.
            status = latest;
          }
          if (!longer) return undefined;
          const added = longer;
          queryClient.setQueryData<ProjectIssues>(queryKey, (old) => old && { ...old, statuses: old.statuses.map((one) => (one.id === statusId ? added : one)) });
          update(statusId, { error: null });
          // A refresh that is still on its way would only bring back the shorter one, so it starts again.
          if (queryClient.isFetching({ queryKey }) > 0) void queryClient.invalidateQueries({ queryKey });
          // Done only once the page shows them, because a caller may move the focus there.
          await new Promise<void>((resolve) => { notifyManager.schedule(resolve); });
          return { before, after: added.issues.issues.length };
        } catch (error) {
          update(statusId, { error: error instanceof Error ? error : new Error(String(error)) });
          return undefined;
        } finally {
          inFlight.current.delete(key);
          update(statusId, { isLoading: false });
        }
      })();
      inFlight.current.set(key, run);
      return run;
    },
    [api, find, prefix, queryClient, queryKey, update],
  );
  const clearError = useCallback((statusId: string) => { update(statusId, { error: null }); }, [update]);
  const stateOf = useCallback((statusId: string) => (store.prefix === prefix ? (store.values[statusId] ?? NOT_LOADING) : NOT_LOADING), [store, prefix]);
  return useMemo(() => ({ stateOf, load, clearError }), [stateOf, load, clearError]);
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
