import { isIssuePrefix } from '@sisyphus/shared';
import { notifyManager, queryOptions, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { createContext, use, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ProjectIssuesQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi, type Api } from './api.ts';
import { PROJECTS_KEY, type Project, type ProjectSettings } from './projects.ts';
import { focusRow } from './row-keys.ts';

// What the list and the board show of each issue. The queries below use it by its name.
graphql(`
  fragment IssuePart on IssuePart {
    issues {
      id
      title
      priority
      canDelete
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
  query MoreIssues($status: ID!, $after: String, $first: Int) {
    status(id: $status) {
      issueCount
      issues(after: $after, first: $first) {
        ...IssuePart
      }
    }
  }
`);

export const DeleteIssue = graphql(`
  mutation DeleteIssue($id: ID!) {
    deleteIssue(id: $id)
  }
`);

export type ProjectIssues = ProjectIssuesQuery['project'];
/** A status with its first issues, or as many as someone loaded. */
export type StatusWithIssues = ProjectIssues['statuses'][number];
export type ListedIssue = StatusWithIssues['issues']['issues'][number];

/** How often to start over while the order keeps changing. */
const MAX_TRIES = 3;
/** How many issues a refresh asks for at a time. */
export const REFRESH_PART_SIZE = 500;
/** Where the statuses of a project and their loaded issues live in the cache. */
export const issuesKeyFor = (prefix: string) => [...PROJECTS_KEY, prefix, 'issues'];
const keyFor = issuesKeyFor;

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
        return loadUntil(api, status, loaded, { first: REFRESH_PART_SIZE, signal });
      });
      return { ...project, statuses: await Promise.all(statuses) };
    },
  });
}

/** How many issues a status had before a load and after it, and which issue came first. */
export interface LoadedMore { before: number; after: number; firstNewId: string | undefined }
export interface LoadFailed { error: Error }
export type LoadMoreResult = LoadedMore | LoadFailed;
export interface LoadMoreState { isLoading: boolean; error: Error | null }
/** Loads the next issues of each status, and tells how each load is going. */
export interface LoadMoreControl {
  stateOf: (statusId: string) => LoadMoreState;
  /** Loads the next issues of a status once, however often someone asks. Missing when there is nothing to load. */
  load: (statusId: string) => Promise<LoadMoreResult | undefined>;
  clearError: (statusId: string) => void;
  /** While true, no new load starts. A load already on its way finishes as usual. */
  setPaused: (paused: boolean) => void;
  isPaused: boolean;
}
const NOT_LOADING: LoadMoreState = { isLoading: false, error: null };
export const LoadMoreContext = createContext<LoadMoreControl | undefined>(undefined);
export function useLoadMore(): LoadMoreControl {
  const control = use(LoadMoreContext);
  if (!control) throw new Error('useLoadMore needs a LoadMoreContext around it');
  return control;
}

/** One controller for the board and the list: which status is loading and what failed. */
export function useLoadMoreController(prefix: string): LoadMoreControl {
  const api = useApi();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => keyFor(prefix), [prefix]);
  const [statusStates, setStatusStates] = useState<{ prefix: string; statuses: Record<string, LoadMoreState> }>({ prefix, statuses: {} });
  if (statusStates.prefix !== prefix) setStatusStates({ prefix, statuses: {} });
  const [pauseState, setPauseState] = useState({ prefix, paused: false });
  if (pauseState.prefix !== prefix) setPauseState({ prefix, paused: false });
  const isPaused = pauseState.prefix === prefix && pauseState.paused;
  const pausedRef = useRef(isPaused);
  useLayoutEffect(() => {
    pausedRef.current = isPaused;
  }, [isPaused]);
  const inFlight = useRef(new Map<string, Map<string, Promise<LoadMoreResult | undefined>>>());
  useLayoutEffect(() => {
    const pendingInPrefix = inFlight.current.get(prefix);
    if (!pendingInPrefix?.size) return;
    const loading = Object.fromEntries([...pendingInPrefix.keys()].map((statusId) => [statusId, { isLoading: true, error: null }]));
    setStatusStates((last) => (last.prefix === prefix ? { ...last, statuses: { ...loading, ...last.statuses } } : last));
  }, [prefix]);
  const find = useCallback((statusId: string) => queryClient.getQueryData<ProjectIssues>(queryKey)?.statuses.find(({ id }) => id === statusId), [queryClient, queryKey]);
  const update = useCallback((statusId: string, change: Partial<LoadMoreState>) => {
    setStatusStates((last) => {
      if (last.prefix !== prefix) return last;
      const before = last.statuses[statusId] ?? NOT_LOADING;
      const after = { ...before, ...change };
      const same = after.isLoading === before.isLoading && after.error === before.error;
      return same ? last : { ...last, statuses: { ...last.statuses, [statusId]: after } };
    });
  }, [prefix]);

  const load = useCallback(
    (statusId: string): Promise<LoadMoreResult | undefined> => {
      if (pausedRef.current) return Promise.resolve(undefined);
      const pending = inFlight.current.get(prefix)?.get(statusId);
      if (pending) { update(statusId, { isLoading: true }); return pending; }
      const first = find(statusId);
      if (!first || first.issues.next === null) return Promise.resolve(undefined);
      const before = first.issues.issues.length;
      update(statusId, { isLoading: true });
      const run = (async (): Promise<LoadMoreResult | undefined> => {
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
          const firstNewId = added.issues.issues[before]?.id;
          queryClient.setQueryData<ProjectIssues>(queryKey, (old) => old && { ...old, statuses: old.statuses.map((one) => (one.id === statusId ? added : one)) });
          update(statusId, { error: null });
          // A refresh that is still on its way would only bring back the shorter one, so it starts again.
          if (queryClient.isFetching({ queryKey }) > 0) void queryClient.invalidateQueries({ queryKey });
          await new Promise<void>((resolve) => { notifyManager.schedule(resolve); });
          return { before, after: added.issues.issues.length, firstNewId };
        } catch (error) {
          const failure = error instanceof Error ? error : new Error(String(error));
          update(statusId, { error: failure });
          return { error: failure };
        } finally {
          const flightsInPrefix = inFlight.current.get(prefix); flightsInPrefix?.delete(statusId); if (!flightsInPrefix?.size) inFlight.current.delete(prefix);
          update(statusId, { isLoading: false });
        }
      })();
      const flights = inFlight.current.get(prefix) ?? new Map<string, Promise<LoadMoreResult | undefined>>();
      inFlight.current.set(prefix, flights); flights.set(statusId, run);
      return run;
    },
    [api, find, prefix, queryClient, queryKey, update],
  );
  const clearError = useCallback((statusId: string) => { update(statusId, { error: null }); }, [update]);
  const setPaused = useCallback((paused: boolean) => {
    pausedRef.current = paused;
    setPauseState({ prefix, paused });
  }, [prefix]);
  const stateOf = useCallback((statusId: string) => (statusStates.prefix === prefix ? (statusStates.statuses[statusId] ?? NOT_LOADING) : NOT_LOADING), [statusStates, prefix]);
  return useMemo(() => ({ stateOf, load, clearError, setPaused, isPaused }), [stateOf, load, clearError, setPaused, isPaused]);
}

/** Loads more at the last loaded row of a status, then moves the focus to its first new issue if the focus stayed. */
export function useLoadMoreAtEnd(): (statusId: string, row: Element) => void {
  const { stateOf, load } = useLoadMore();
  return useCallback(
    (statusId: string, row: Element) => {
      if (stateOf(statusId).error) return;
      const focused = row.ownerDocument.activeElement;
      void load(statusId).then((result) => {
        if (!result || 'error' in result || result.firstNewId === undefined) return;
        if (row.ownerDocument.activeElement !== focused || !row.isConnected) return;
        const target = row.ownerDocument.getElementById(result.firstNewId);
        if (target?.matches('[data-row]') && row.ownerDocument.contains(target)) focusRow(target);
      });
    },
    [load, stateOf],
  );
}

/**
 * Loads more of a status until it has at least this many issues, or all of them. Starts over if their
 * order changed meanwhile, because one could then be missing or show up twice. A refresh asks for large
 * parts, capped to what is still missing, so that it keeps exactly as many as were loaded.
 */
async function loadUntil(
  api: Api,
  status: StatusWithIssues,
  wanted: number,
  { first: chunkSize, signal }: { first?: number; signal?: AbortSignal } = {},
): Promise<StatusWithIssues> {
  let { issueCount } = status;
  let { issues, next } = status.issues;
  let tries = 1;
  while (next !== null && issues.length < wanted) {
    const first = chunkSize === undefined ? undefined : Math.min(chunkSize, wanted - issues.length);
    try {
      const after: string = next;
      const more = await loadPart(after, first);
      issues = [...issues, ...more.issues.issues];
      ({ issueCount } = more);
      ({ next } = more.issues);
    } catch (error) {
      const isChanged = error instanceof RequestError && error.code === 'ORDER_CHANGED';
      if (!isChanged || tries === MAX_TRIES) throw error;
      tries += 1;
      const start = await loadPart(null, chunkSize === undefined ? undefined : Math.min(chunkSize, wanted));
      ({ issueCount } = start);
      ({ issues, next } = start.issues);
    }
  }
  return { ...status, issueCount, issues: { issues, next } };

  async function loadPart(after: string | null, first: number | undefined) {
    return (await api.query(MoreIssues, { status: status.id, after, first }, signal)).status;
  }
}

const CATEGORY_ORDER: StatusWithIssues['category'][] = ['ACTIVE', 'NOT_STARTED', 'DONE', 'CANCELED'];

/**
 * Removes a deleted issue from the cached issues, counts and open-issue counts right away, then
 * refreshes every project query. `next` stays as it is: it still points at the same place in the order.
 */
export function removeIssueFromCache(
  queryClient: QueryClient,
  prefix: string,
  { id, statusId, isOpen }: { id: string; statusId?: string; isOpen: boolean },
): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  const openCount = (count: number) => (isOpen ? Math.max(0, count - 1) : count);
  notifyManager.batch(() => {
    queryClient.setQueryData<ProjectIssues>([...PROJECTS_KEY, prefix, 'issues'], (old) => {
      if (!old) return old;
      return {
        ...old,
        statuses: old.statuses.map((status) => {
          const holdsIt = status.issues.issues.some((one) => one.id === id);
          const isItsStatus = status.id === statusId;
          if (!holdsIt && !isItsStatus) return status;
          const issues = holdsIt ? status.issues.issues.filter((one) => one.id !== id) : status.issues.issues;
          return { ...status, issueCount: Math.max(0, status.issueCount - 1), issues: { ...status.issues, issues } };
        }),
      };
    });
    queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((one) => (one.prefix === prefix ? { ...one, openIssueCount: openCount(one.openIssueCount) } : one)));
    queryClient.setQueryData<Project>([...PROJECTS_KEY, prefix], (old) => old && { ...old, openIssueCount: openCount(old.openIssueCount) });
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, prefix, 'settings'], (old) => {
      if (!old) return old;
      const statuses = statusId ? old.statuses.map((one) => (one.id === statusId ? { ...one, issueCount: Math.max(0, one.issueCount - 1) } : one)) : old.statuses;
      return { ...old, statuses, hasIssues: statuses.some((one) => one.issueCount > 0), openIssueCount: openCount(old.openIssueCount) };
    });
  });
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}

/** The statuses that have issues, in the order of a list. What comes next is above what comes later. */
export function groupsOf(statuses: StatusWithIssues[]): StatusWithIssues[] {
  return CATEGORY_ORDER.flatMap((category) => {
    const found = statuses.filter((status) => status.category === category && status.issueCount > 0);
    // So that To do is above Backlog.
    return category === 'NOT_STARTED' ? found.reverse() : found;
  });
}
