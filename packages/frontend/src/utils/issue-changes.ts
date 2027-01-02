import { notifyManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { ChangeIssueMutation, Priority, StatusCategory } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { ACCOUNTS_KEY, type Person } from './accounts.ts';
import { RequestError, type Api } from './api.ts';
import { issueKeyFor, type Issue } from './issue.ts';
import { issuesKeyFor, type ListedIssue, type ProjectIssues, type StatusWithIssues } from './issues.ts';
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

/** What a picker knows that the change itself doesn't carry: the project's statuses and everyone who can be assigned. */
export interface IssueChangeOptions {
  statuses?: readonly StatusWithIssues[];
  accounts?: readonly Person[];
}

type SavedIssue = ChangeIssueMutation['changeIssue'];
type IssueStatus = Issue['status'];
type IssueAssignee = Issue['assignee'];
type ChangeProperty = 'status' | 'priority' | 'assignee';
type CacheKind = 'issue' | 'list' | 'project' | 'projects';

const PRIORITY_LABELS: Record<Priority, string> = {
  URGENT: 'Urgent',
  HIGH: 'High',
  MEDIUM: 'Medium',
  LOW: 'Low',
  NONE: 'No priority',
};
const FALLBACK_REASON = 'The server had a problem, so the change wasn’t saved.';

/** What the failed-change notice shows. Only one is shown at a time; a newer failure replaces an older one. */
export interface FailedChangeNotice {
  id: number;
  prefix: string;
  issueId: string;
  title: string;
  reason: string;
}

interface QueueEntry {
  token: number;
  change: IssueChange;
  status?: IssueStatus;
  assignee?: IssueAssignee;
  resolve: (saved: boolean) => void;
  promise: Promise<boolean>;
}

interface Place {
  statusId: string;
  index: number;
}

interface BaseSnapshot {
  confirmed: {
    title: string;
    priority: Priority;
    canDelete: boolean;
    assignee: IssueAssignee;
    status: IssueStatus;
  };
  hadIssue: boolean;
  hadIssues: boolean;
  hadProject: boolean;
  hadProjects: boolean;
  /** Where the issue was loaded, before any pending change. */
  place?: Place;
  /** The project's internal ID, when it was known, to find it among all projects. */
  projectId?: string;
}

interface DerivedState {
  status: IssueStatus;
  priority: Priority;
  assignee: IssueAssignee;
  /** True when a pending status change moves the issue to the top of its status. */
  movesToTop: boolean;
}

interface StatusCountTracking {
  /** The confirmed status whose snapshot the cached count for this status is based on. */
  baseline: string;
  /** The difference this queue has applied to the cached count on top of that snapshot. */
  applied: number;
}

interface IssueQueueState {
  api: Api;
  prefix: string;
  id: string;
  base: BaseSnapshot;
  pending: QueueEntry[];
  failed?: QueueEntry;
  processing: boolean;
  /** Set when a session reset abandons this queue. */
  aborted: boolean;
  /** Per status, the snapshot baseline and delta this queue has applied to its cached count. */
  listCounts: Map<string, StatusCountTracking>;
  /** Whether the project snapshot taken from the server included this issue as open. */
  baselineOpenSingle: boolean;
  baselineOpenList: boolean;
  /** The difference applied to each project's open count from its server snapshot so far. */
  appliedOpenSingle: number;
  appliedOpenList: number;
  /** Whether a fresh server snapshot of each project query arrived while changes were pending. */
  projectRefreshed: boolean;
  projectsRefreshed: boolean;
  /** How much each refreshed query's server count differed from the snapshot before it. */
  refreshOpenSingle: number;
  refreshOpenList: number;
}

interface ChangeStore {
  notice?: FailedChangeNotice | undefined;
  listeners: Set<() => void>;
  queues: Map<string, IssueQueueState>;
  nextId: number;
  writing: number;
  cacheUnsubscribe?: (() => void) | undefined;
  /** The last list statuses seen, so a manual write can be told apart from another change to the count. */
  listStatuses: Map<string, Map<string, StatusWithIssues>>;
  /** The last server count of each project query, without any queued local counts. */
  rawOpenSingle: Map<string, number>;
  rawOpenList: Map<string, number>;
}

const stores = new WeakMap<QueryClient, ChangeStore>();

function storeOf(queryClient: QueryClient): ChangeStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = {
      listeners: new Set(),
      queues: new Map(),
      nextId: 0,
      writing: 0,
      listStatuses: new Map(),
      rawOpenSingle: new Map(),
      rawOpenList: new Map(),
    };
    stores.set(queryClient, store);
  }
  return store;
}

function emit(store: ChangeStore): void {
  for (const listener of store.listeners) listener();
}

const queueKey = (prefix: string, id: string) => `${prefix}\0${id}`;

const toIssueStatus = ({ id, name, color, category }: Pick<StatusWithIssues, 'id' | 'name' | 'color' | 'category'>): IssueStatus => ({
  id,
  name,
  color,
  category,
});

const isOpen = (category: StatusCategory) => category === 'NOT_STARTED' || category === 'ACTIVE';

const propertyOf = (change: IssueChange): ChangeProperty => ('status' in change ? 'status' : 'priority' in change ? 'priority' : 'assignee');

function captureBase(queryClient: QueryClient, prefix: string, id: string): BaseSnapshot | undefined {
  const issueKey = issueKeyFor(prefix, id);
  const issuesKey = issuesKeyFor(prefix);
  const full = queryClient.getQueryData<Issue>(issueKey);
  const issues = queryClient.getQueryData<ProjectIssues>(issuesKey);
  const listedStatus = issues?.statuses.find((status) => status.issues.issues.some((issue) => issue.id === id));
  const listed = listedStatus?.issues.issues.find((issue) => issue.id === id);
  const status = full?.status ?? (listedStatus ? toIssueStatus(listedStatus) : undefined);
  if (!status || (!full && !listed)) return undefined;

  const confirmed = full
    ? { title: full.title, priority: full.priority, canDelete: full.canDelete, assignee: full.assignee, status: full.status }
    : {
      title: listed?.title ?? '',
      priority: listed?.priority ?? 'NONE',
      canDelete: listed?.canDelete ?? false,
      assignee: listed?.assignee ?? null,
      status,
    };
  let place: Place | undefined;
  if (listedStatus && listed) {
    place = { statusId: listedStatus.id, index: listedStatus.issues.issues.findIndex((issue) => issue.id === id) };
  }
  const project = queryClient.getQueryData<Project>([...PROJECTS_KEY, prefix]);
  return {
    confirmed,
    hadIssue: full !== undefined,
    hadIssues: issues !== undefined,
    hadProject: project !== undefined,
    hadProjects: queryClient.getQueryData(PROJECTS_KEY) !== undefined,
    place,
    projectId: project?.id ?? issues?.id,
  };
}

/** Applies the pending changes in order to the last confirmed state. */
function deriveState(base: BaseSnapshot, pending: readonly QueueEntry[]): DerivedState {
  let status = base.confirmed.status;
  let priority = base.confirmed.priority;
  let assignee = base.confirmed.assignee;
  let movesToTop = false;
  for (const entry of pending) {
    if (entry.status) {
      if (entry.status.id !== status.id) {
        status = entry.status;
        movesToTop = true;
      } else {
        status = entry.status;
      }
    } else if ('priority' in entry.change) {
      priority = entry.change.priority;
    } else {
      assignee = entry.assignee ?? null;
    }
  }
  return { status, priority, assignee, movesToTop };
}

const sameAssignee = (one: IssueAssignee, other: IssueAssignee) =>
  one?.email === other?.email && one?.name === other?.name;

function sameListedItem(one: ListedIssue, other: ListedIssue): boolean {
  return one.id === other.id
    && one.title === other.title
    && one.priority === other.priority
    && one.canDelete === other.canDelete
    && sameAssignee(one.assignee, other.assignee);
}

function sameOrdinalKey(one: readonly unknown[], other: readonly unknown[]): boolean {
  return one.length === other.length && one.every((part, index) => part === other[index]);
}

function cacheKindOf(state: IssueQueueState, key: readonly unknown[]): CacheKind | undefined {
  if (sameOrdinalKey(key, issueKeyFor(state.prefix, state.id))) return 'issue';
  if (sameOrdinalKey(key, issuesKeyFor(state.prefix))) return 'list';
  if (sameOrdinalKey(key, [...PROJECTS_KEY, state.prefix])) return 'project';
  if (sameOrdinalKey(key, PROJECTS_KEY)) return 'projects';
  return undefined;
}

function ensureCacheSubscription(queryClient: QueryClient, store: ChangeStore): void {
  if (store.cacheUnsubscribe) return;
  store.cacheUnsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (store.writing > 0 || event.type !== 'updated') return;
    if (event.action.type !== 'success' && event.action.type !== 'setState') return;
    // Only a finished query fetch carries data that the server confirmed. `setQueryData` writes mark
    // themselves as manual, so an optimistic write or an old cached value can't replace the base.
    const confirmed = event.action.type === 'success' && !event.action.manual;
    handleCacheChange(queryClient, store, event.query.queryKey as readonly unknown[], confirmed);
  });
}

function stopIdleCacheSubscription(store: ChangeStore): void {
  const isActive = [...store.queues.values()].some((state) => !state.aborted && (state.pending.length > 0 || state.failed !== undefined));
  if (isActive) return;
  store.cacheUnsubscribe?.();
  store.cacheUnsubscribe = undefined;
}

function findLocation(issues: ProjectIssues, id: string) {
  for (const status of issues.statuses) {
    const index = status.issues.issues.findIndex((issue) => issue.id === id);
    if (index === -1) continue;
    const item = status.issues.issues[index];
    if (item) return { statusId: status.id, index, item, status };
  }
  return undefined;
}

function rememberListStatuses(store: ChangeStore, prefix: string, issues: ProjectIssues | undefined): void {
  if (!issues) {
    store.listStatuses.delete(prefix);
    return;
  }
  store.listStatuses.set(prefix, new Map(issues.statuses.map((status) => [status.id, status])));
}

function projectInList(projects: readonly Project[] | undefined, state: IssueQueueState): Project | undefined {
  if (!projects) return undefined;
  const id = state.base.projectId;
  return projects.find((project) => (id ? project.id === id : project.prefix === state.prefix.toUpperCase()));
}

function sumApplied(store: ChangeStore, prefix: string, field: 'appliedOpenSingle' | 'appliedOpenList'): number {
  let total = 0;
  for (const state of store.queues.values()) {
    if (!state.aborted && state.prefix === prefix) total += state[field];
  }
  return total;
}

/** Takes the current project counts, minus what active queues already added, as the server snapshot. */
function captureRawOpenSnapshots(store: ChangeStore, queryClient: QueryClient, state: IssueQueueState): void {
  const single = queryClient.getQueryData<Project>([...PROJECTS_KEY, state.prefix])?.openIssueCount;
  if (single !== undefined) store.rawOpenSingle.set(state.prefix, single - sumApplied(store, state.prefix, 'appliedOpenSingle'));
  const listed = projectInList(queryClient.getQueryData<Project[]>(PROJECTS_KEY), state);
  if (listed) store.rawOpenList.set(state.prefix, listed.openIssueCount - sumApplied(store, state.prefix, 'appliedOpenList'));
}

function sameStatusSnapshot(one: StatusWithIssues, other: StatusWithIssues): boolean {
  return one.issueCount === other.issueCount
    && one.issues.next === other.issues.next
    && one.issues.issues.length === other.issues.issues.length
    && one.issues.issues.every((issue, index) => {
      const item = other.issues.issues[index];
      return item !== undefined && sameListedItem(issue, item);
    });
}

/**
 * Tells whether a manual list write only removed another issue from a status (deleting an issue), rather than
 * replacing the status with a server snapshot that predates a pending change (loading more rows).
 */
function looksLikeIncrementalRemoval(previous: StatusWithIssues, status: StatusWithIssues, issueId: string): boolean {
  if (status.issueCount !== Math.max(0, previous.issueCount - 1)) return false;
  const before = previous.issues.issues.map((issue) => issue.id);
  const after = status.issues.issues.map((issue) => issue.id);
  // Dropping a pending issue's own optimistic row means a snapshot without the optimistic change.
  if (before.includes(issueId) && !after.includes(issueId)) return false;
  if (before.length === after.length) return before.every((id, index) => id === after[index]);
  if (before.length !== after.length + 1) return false;
  let skipped = false;
  let at = 0;
  for (const id of before) {
    if (!skipped && id !== after[at]) {
      skipped = true;
      continue;
    }
    if (id !== after[at]) return false;
    at += 1;
  }
  return skipped;
}

/** Changes the baseline when the refreshed snapshot already carried the newly confirmed status, not when it predated it. */
function adoptConfirmedStatus(state: IssueQueueState, previous: IssueStatus, status: IssueStatus): void {
  if (previous.id === status.id && previous.category === status.category) return;
  const openChange = Number(isOpen(status.category)) - Number(isOpen(previous.category));
  if (state.projectRefreshed) {
    if (state.refreshOpenSingle === openChange) state.baselineOpenSingle = isOpen(status.category);
    state.projectRefreshed = false;
  }
  if (state.projectsRefreshed) {
    if (state.refreshOpenList === openChange) state.baselineOpenList = isOpen(status.category);
    state.projectsRefreshed = false;
  }
}

function failureMatchesConfirmed(failed: QueueEntry, confirmed: BaseSnapshot['confirmed']): boolean {
  if ('status' in failed.change) return confirmed.status.id === failed.change.status;
  if ('priority' in failed.change) return confirmed.priority === failed.change.priority;
  const target = failed.change.assignee;
  return target === null ? confirmed.assignee === null : confirmed.assignee?.email === target;
}

function clearFailure(store: ChangeStore, state: IssueQueueState): void {
  state.failed = undefined;
  clearNoticeFor(store, state.prefix, state.id);
  const key = queueKey(state.prefix, state.id);
  if (store.queues.get(key) === state && state.pending.length === 0 && !state.processing) {
    store.queues.delete(key);
    stopIdleCacheSubscription(store);
  }
}

function syncFailureAfterConfirmedChange(store: ChangeStore, state: IssueQueueState, derived: DerivedState): void {
  const failed = state.failed;
  if (!failed) return;
  if (failureMatchesConfirmed(failed, state.base.confirmed)) {
    clearFailure(store, state);
    return;
  }
  const notice = store.notice;
  if (notice?.prefix !== state.prefix || notice.issueId !== state.id) return;
  const title = failureTitle(state.id, failed.change, derived);
  if (notice.title === title) return;
  store.notice = { ...notice, title };
  emit(store);
}

function handleCacheChange(queryClient: QueryClient, store: ChangeStore, key: readonly unknown[], confirmed: boolean): void {
  const matching: Array<{ state: IssueQueueState; kind: CacheKind }> = [];
  for (const state of store.queues.values()) {
    if (state.aborted) continue;
    const kind = cacheKindOf(state, key);
    if (!kind) continue;
    if (state.pending.length === 0) {
      if (!confirmed || !state.failed) continue;
    }
    matching.push({ state, kind });
  }
  if (matching.length === 0) return;

  const listStates = matching.filter(({ kind }) => kind === 'list');
  const listPrefix = listStates[0]?.state.prefix;
  const listData = listPrefix ? queryClient.getQueryData<ProjectIssues>(issuesKeyFor(listPrefix)) : undefined;
  const previousStatuses = listPrefix ? store.listStatuses.get(listPrefix) : undefined;
  const manualReplacements = new Map<IssueQueueState, Set<string>>();
  if (!confirmed && listData) {
    for (const { state } of listStates) {
      const replaced = new Set<string>();
      for (const status of listData.statuses) {
        const previous = previousStatuses?.get(status.id);
        if (!previous || (!sameStatusSnapshot(previous, status) && !looksLikeIncrementalRemoval(previous, status, state.id))) {
          replaced.add(status.id);
        }
      }
      manualReplacements.set(state, replaced);
    }
  }

  const rawSingleChanges = new Map<string, number>();
  const rawListChanges = new Map<string, number>();
  for (const { state, kind } of matching) {
    if (kind === 'project' && !rawSingleChanges.has(state.prefix)) {
      const count = queryClient.getQueryData<Project>([...PROJECTS_KEY, state.prefix])?.openIssueCount;
      if (confirmed) {
        const previous = store.rawOpenSingle.get(state.prefix);
        if (count !== undefined) store.rawOpenSingle.set(state.prefix, count);
        rawSingleChanges.set(state.prefix, count !== undefined && previous !== undefined ? count - previous : 0);
      } else {
        if (count !== undefined) store.rawOpenSingle.set(state.prefix, count - sumApplied(store, state.prefix, 'appliedOpenSingle'));
        rawSingleChanges.set(state.prefix, 0);
      }
    }
    if (kind === 'projects' && !rawListChanges.has(state.prefix)) {
      const count = projectInList(queryClient.getQueryData<Project[]>(PROJECTS_KEY), state)?.openIssueCount;
      if (confirmed) {
        const previous = store.rawOpenList.get(state.prefix);
        if (count !== undefined) store.rawOpenList.set(state.prefix, count);
        rawListChanges.set(state.prefix, count !== undefined && previous !== undefined ? count - previous : 0);
      } else {
        if (count !== undefined) store.rawOpenList.set(state.prefix, count - sumApplied(store, state.prefix, 'appliedOpenList'));
        rawListChanges.set(state.prefix, 0);
      }
    }
  }

  for (const { state, kind } of matching) {
    if (kind === 'issue') {
      const issue = queryClient.getQueryData<Issue>(issueKeyFor(state.prefix, state.id));
      if (issue) {
        state.base.hadIssue = true;
        if (confirmed) {
          const previous = state.base.confirmed.status;
          state.base.confirmed = {
            title: issue.title,
            priority: issue.priority,
            canDelete: issue.canDelete,
            assignee: issue.assignee,
            status: issue.status,
          };
          adoptConfirmedStatus(state, previous, issue.status);
          if (issue.status.id !== previous.id && state.base.place) {
            state.base.place = { statusId: issue.status.id, index: 0 };
          }
        }
      }
    }
    if (kind === 'list') {
      const issues = queryClient.getQueryData<ProjectIssues>(issuesKeyFor(state.prefix));
      if (issues) {
        state.base.hadIssues = true;
        state.base.projectId ??= issues.id;
        const location = findLocation(issues, state.id);
        if (confirmed) {
          if (location) {
            const previous = state.base.confirmed.status;
            const status = toIssueStatus(location.status);
            state.base.confirmed = {
              title: location.item.title,
              priority: location.item.priority,
              canDelete: location.item.canDelete,
              assignee: location.item.assignee,
              status,
            };
            adoptConfirmedStatus(state, previous, status);
            state.base.place = { statusId: location.statusId, index: location.index };
          } else {
            state.base.place = undefined;
          }
          state.listCounts.clear();
        } else {
          if (location && location.statusId === state.base.confirmed.status.id) {
            state.base.place = { statusId: location.statusId, index: location.index };
          } else if (!location) {
            state.base.place = undefined;
          }
          const replaced = manualReplacements.get(state);
          if (replaced) {
            for (const statusId of replaced) {
              state.listCounts.set(statusId, { baseline: state.base.confirmed.status.id, applied: 0 });
            }
          }
        }
      }
    }
    if (kind === 'project') {
      const project = queryClient.getQueryData<Project>([...PROJECTS_KEY, state.prefix]);
      if (project) {
        state.base.hadProject = true;
        state.base.projectId ??= project.id;
      }
      // Only a server-confirmed fetch can replace the snapshot we track against. A manual write
      // (such as deleting another issue) already changed the current count, so keep the tracking
      // and let reconciliation apply only the difference that is still missing.
      if (confirmed) {
        const rawChange = rawSingleChanges.get(state.prefix) ?? 0;
        const derived = deriveState(state.base, state.pending);
        const baseOpen = isOpen(state.base.confirmed.status.category);
        const desiredOpen = isOpen(derived.status.category);
        const pendingChange = Number(desiredOpen) - Number(baseOpen);
        state.baselineOpenSingle = pendingChange !== 0 && rawChange === pendingChange ? desiredOpen : baseOpen;
        state.appliedOpenSingle = 0;
        state.projectRefreshed = true;
        state.refreshOpenSingle = rawChange;
      }
    }
    if (kind === 'projects') {
      if (queryClient.getQueryData<Project[]>(PROJECTS_KEY)) state.base.hadProjects = true;
      if (confirmed) {
        const rawChange = rawListChanges.get(state.prefix) ?? 0;
        const derived = deriveState(state.base, state.pending);
        const baseOpen = isOpen(state.base.confirmed.status.category);
        const desiredOpen = isOpen(derived.status.category);
        const pendingChange = Number(desiredOpen) - Number(baseOpen);
        state.baselineOpenList = pendingChange !== 0 && rawChange === pendingChange ? desiredOpen : baseOpen;
        state.appliedOpenList = 0;
        state.projectsRefreshed = true;
        state.refreshOpenList = rawChange;
      }
    }
    const derived = deriveState(state.base, state.pending);
    reconcileState(queryClient, store, state, derived);
    if (confirmed && state.failed && (kind === 'issue' || kind === 'list')) {
      syncFailureAfterConfirmedChange(store, state, deriveState(state.base, state.pending));
    }
  }
  if (listPrefix) rememberListStatuses(store, listPrefix, queryClient.getQueryData<ProjectIssues>(issuesKeyFor(listPrefix)));
}

const resetTrackingFromBase = (state: IssueQueueState): void => {
  const { status } = state.base.confirmed;
  state.listCounts.clear();
  state.baselineOpenSingle = isOpen(status.category);
  state.baselineOpenList = isOpen(status.category);
  state.appliedOpenSingle = 0;
  state.appliedOpenList = 0;
  state.projectRefreshed = false;
  state.projectsRefreshed = false;
  state.refreshOpenSingle = 0;
  state.refreshOpenList = 0;
};

/**
 * Writes the desired state from the cache's actual current contents: the cached issue's fields, the list's
 * membership and placement, the status counts and the project's open count. It always writes, so a refetch
 * that arrived while a change was on its way can't leave a saved value unwritten, and counts never drift.
 */
function reconcileState(
  queryClient: QueryClient,
  store: ChangeStore,
  state: IssueQueueState,
  desired: DerivedState,
): void {
  store.writing += 1;
  try {
    notifyManager.batch(() => {
      queryClient.setQueryData<Issue>(issueKeyFor(state.prefix, state.id), (old) => old && {
        ...old,
        priority: desired.priority,
        assignee: desired.assignee,
        status: desired.status,
      });
      reconcileList(queryClient, store, state, desired);
      reconcileOpenCount(queryClient, state, desired);
    });
  } finally {
    store.writing -= 1;
  }
}

function reconcileList(queryClient: QueryClient, store: ChangeStore, state: IssueQueueState, desired: DerivedState): void {
  const issuesKey = issuesKeyFor(state.prefix);
  const old = queryClient.getQueryData<ProjectIssues>(issuesKey);
  if (!old) return;
  const found = findLocation(old, state.id);
  const location = found && { statusId: found.statusId, index: found.index, item: found.item };
  const targetId = desired.status.id;
  const targetExists = old.statuses.some((status) => status.id === targetId);
  // Only an issue that was in the loaded list when the confirmed snapshot was read, or one being moved
  // to the top right now, belongs in the loaded list. An optimistic row for an unlisted issue is not a
  // confirmed membership, so a rollback removes it instead of adding a row at the top of its old status.
  const shouldPlace = targetExists && (desired.movesToTop || state.base.place?.statusId === targetId);
  let insertIndex = 0;
  if (shouldPlace) {
    if (desired.movesToTop) insertIndex = 0;
    else if (location?.statusId === targetId) insertIndex = location.index;
    else if (state.base.place?.statusId === targetId) insertIndex = state.base.place.index;
  }
  const statuses = old.statuses.map((status) => {
    const existing = status.issues.issues;
    const hasIt = existing.some((issue) => issue.id === state.id);
    let issues = hasIt ? existing.filter((issue) => issue.id !== state.id) : existing;
    let issuesChanged = hasIt;
    if (shouldPlace && status.id === targetId) {
      const index = Math.max(0, Math.min(insertIndex, issues.length));
      const item: ListedIssue = {
        id: state.id,
        title: state.base.confirmed.title,
        priority: desired.priority,
        canDelete: state.base.confirmed.canDelete,
        assignee: desired.assignee,
      };
      if (location?.statusId === targetId && !desired.movesToTop && location.index === index && sameListedItem(location.item, item)) {
        issues = existing;
        issuesChanged = false;
      } else {
        issues = [...issues.slice(0, index), item, ...issues.slice(index)];
        issuesChanged = true;
      }
    }
    const tracking = state.listCounts.get(status.id) ?? { baseline: state.base.confirmed.status.id, applied: 0 };
    const wanted = (status.id === targetId ? 1 : 0) - (status.id === tracking.baseline ? 1 : 0);
    const issueCount = Math.max(0, status.issueCount + (wanted - tracking.applied));
    state.listCounts.set(status.id, { baseline: tracking.baseline, applied: wanted });
    if (!issuesChanged && issueCount === status.issueCount) return status;
    return { ...status, issueCount, issues: issuesChanged ? { ...status.issues, issues } : status.issues };
  });
  let result = old;
  if (statuses.some((status, index) => status !== old.statuses[index])) {
    result = { ...old, statuses };
    queryClient.setQueryData<ProjectIssues>(issuesKey, (current) => current && { ...current, statuses });
  }
  rememberListStatuses(store, state.prefix, result);
}

function reconcileOpenCount(queryClient: QueryClient, state: IssueQueueState, desired: DerivedState): void {
  const open = Number(isOpen(desired.status.category));
  const singleDelta = open - Number(state.baselineOpenSingle) - state.appliedOpenSingle;
  const projectKey = [...PROJECTS_KEY, state.prefix];
  if (singleDelta !== 0 && queryClient.getQueryData<Project>(projectKey)) {
    queryClient.setQueryData<Project>(projectKey, (old) => old && {
      ...old,
      openIssueCount: Math.max(0, old.openIssueCount + singleDelta),
    });
  }
  state.appliedOpenSingle += singleDelta;
  const listDelta = open - Number(state.baselineOpenList) - state.appliedOpenList;
  if (listDelta !== 0 && queryClient.getQueryData<Project[]>(PROJECTS_KEY)) {
    queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((project) => (
      (state.base.projectId ? project.id === state.base.projectId : project.prefix === state.prefix.toUpperCase())
        ? { ...project, openIssueCount: Math.max(0, project.openIssueCount + listDelta) }
        : project
    )));
  }
  state.appliedOpenList += listDelta;
}

function makeEntry(entry: Omit<QueueEntry, 'token' | 'resolve' | 'promise'>, token: number): QueueEntry {
  let resolve!: (saved: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  return { ...entry, token, resolve, promise };
}

function nextToken(store: ChangeStore): number {
  store.nextId += 1;
  return store.nextId;
}

function resolveChange(
  queryClient: QueryClient,
  prefix: string,
  change: IssueChange,
  options: IssueChangeOptions,
  fallbackStatus: IssueStatus,
): Pick<QueueEntry, 'status' | 'assignee'> {
  if ('status' in change) {
    const statuses = options.statuses ?? queryClient.getQueryData<ProjectIssues>(issuesKeyFor(prefix))?.statuses ?? [];
    const found = statuses.find((status) => status.id === change.status);
    return {
      status: found ? toIssueStatus(found) : { ...fallbackStatus, id: change.status },
    };
  }
  if ('assignee' in change) {
    if (change.assignee === null) return { assignee: null };
    const accounts = options.accounts ?? queryClient.getQueryData<{ accounts: Person[] }>(ACCOUNTS_KEY)?.accounts ?? [];
    const person = accounts.find((account) => account.email === change.assignee);
    return { assignee: person ? { name: person.name, email: person.email } : { name: change.assignee, email: change.assignee } };
  }
  return {};
}

/**
 * Shows a property change at once in every cache that holds the issue, and saves it in order with the
 * issue's other changes. A refusal rolls back only that change and shows the reason. Resolves with
 * whether this change was saved.
 */
export function changeIssue(
  queryClient: QueryClient,
  api: Api,
  prefix: string,
  id: string,
  change: IssueChange,
  options: IssueChangeOptions = {},
): Promise<boolean> {
  const store = storeOf(queryClient);
  const key = queueKey(prefix, id);
  let state = store.queues.get(key);
  let newBase = false;
  if (!state) {
    const base = captureBase(queryClient, prefix, id);
    if (!base) return Promise.resolve(false);
    state = {
      api,
      prefix,
      id,
      base,
      pending: [],
      processing: false,
      aborted: false,
      listCounts: new Map(),
      baselineOpenSingle: isOpen(base.confirmed.status.category),
      baselineOpenList: isOpen(base.confirmed.status.category),
      appliedOpenSingle: 0,
      appliedOpenList: 0,
      projectRefreshed: false,
      projectsRefreshed: false,
      refreshOpenSingle: 0,
      refreshOpenList: 0,
    };
    store.queues.set(key, state);
    newBase = true;
  } else if (state.pending.length === 0) {
    const base = captureBase(queryClient, prefix, id);
    if (base) {
      state.base = base;
      resetTrackingFromBase(state);
      newBase = true;
    }
  }
  if (newBase) {
    rememberListStatuses(store, prefix, queryClient.getQueryData<ProjectIssues>(issuesKeyFor(prefix)));
    captureRawOpenSnapshots(store, queryClient, state);
  }
  if (state.failed && propertyOf(state.failed.change) === propertyOf(change)) {
    state.failed = undefined;
    clearNoticeFor(store, prefix, id);
  }
  const entry = makeEntry({ change, ...resolveChange(queryClient, prefix, change, options, state.base.confirmed.status) }, nextToken(store));
  const current = deriveState(state.base, state.pending);
  store.writing += 1;
  try {
    cancelBeforeWrite(queryClient, state, entry, current.status);
  } finally {
    store.writing -= 1;
  }
  state.pending.push(entry);
  const next = deriveState(state.base, state.pending);
  ensureCacheSubscription(queryClient, store);
  reconcileState(queryClient, store, state, next);
  void processQueue(queryClient, state);
  return entry.promise;
}

const isAborted = (state: IssueQueueState) => state.aborted;

async function processQueue(queryClient: QueryClient, state: IssueQueueState): Promise<void> {
  if (state.processing) return;
  state.processing = true;
  const store = storeOf(queryClient);
  try {
    while (!isAborted(state) && state.pending.length > 0) {
      const entry = state.pending[0];
      if (!entry) break;
      let saved: SavedIssue;
      try {
        const answer = await state.api.query(ChangeIssue, { id: state.id, ...entry.change });
        saved = answer.changeIssue;
      } catch (error) {
        if (isAborted(state)) return;
        state.pending.shift();
        const next = deriveState(state.base, state.pending);
        reconcileState(queryClient, store, state, next);
        showFailure(store, state, entry, error, next);
        entry.resolve(false);
        if (error instanceof RequestError && error.failure === 'unreachable') invalidateAfterUnreachable(queryClient, state);
        else invalidateMissing(queryClient, state, false);
        continue;
      }
      if (isAborted(state)) return;
      state.pending.shift();
      const previousConfirmed = state.base.confirmed;
      const savedIssueStatus = savedStatus(saved, previousConfirmed.status);
      const confirmedOpenChanged = isOpen(savedIssueStatus.category) !== isOpen(previousConfirmed.status.category);
      const projectRefreshed = state.projectRefreshed;
      const projectsRefreshed = state.projectsRefreshed;
      store.writing += 1;
      try {
        const issueKey = issueKeyFor(state.prefix, state.id);
        void queryClient.cancelQueries({ queryKey: issueKey, exact: true });
        void queryClient.cancelQueries({ queryKey: issuesKeyFor(state.prefix), exact: true });
        if (confirmedOpenChanged) {
          void queryClient.cancelQueries({ queryKey: [...PROJECTS_KEY, state.prefix], exact: true });
          void queryClient.cancelQueries({ queryKey: PROJECTS_KEY, exact: true });
        }
        if (savedIssueStatus.id !== previousConfirmed.status.id) {
          state.base.place = { statusId: savedIssueStatus.id, index: 0 };
        }
        state.base.confirmed = {
          title: saved.title,
          priority: saved.priority,
          canDelete: saved.canDelete,
          assignee: saved.assignee,
          status: savedIssueStatus,
        };
        adoptConfirmedStatus(state, previousConfirmed.status, savedIssueStatus);
        const next = deriveState(state.base, state.pending);
        reconcileState(queryClient, store, state, next);
      } finally {
        store.writing -= 1;
      }
      entry.resolve(true);
      invalidateMissing(queryClient, state, confirmedOpenChanged, { project: projectRefreshed, projects: projectsRefreshed });
    }
  } finally {
    state.processing = false;
    if (!state.aborted) {
      if (store.queues.get(queueKey(state.prefix, state.id)) === state && state.pending.length === 0 && !state.failed) {
        store.queues.delete(queueKey(state.prefix, state.id));
      }
      stopIdleCacheSubscription(store);
    }
  }
}

function savedStatus(saved: SavedIssue, previous: IssueStatus): IssueStatus {
  const status = saved.status as IssueStatus | undefined;
  return status ? { id: status.id, name: status.name, color: status.color, category: status.category } : previous;
}

function showFailure(store: ChangeStore, state: IssueQueueState, entry: QueueEntry, error: unknown, derived: DerivedState): void {
  const oldNotice = store.notice;
  if (oldNotice && (oldNotice.prefix !== state.prefix || oldNotice.issueId !== state.id)) {
    const oldState = store.queues.get(queueKey(oldNotice.prefix, oldNotice.issueId));
    if (oldState?.failed) {
      oldState.failed = undefined;
      if (store.queues.get(queueKey(oldState.prefix, oldState.id)) === oldState && oldState.pending.length === 0 && !oldState.processing) {
        store.queues.delete(queueKey(oldState.prefix, oldState.id));
      }
    }
  }
  state.failed = entry;
  store.nextId += 1;
  store.notice = {
    id: store.nextId,
    prefix: state.prefix,
    issueId: state.id,
    title: failureTitle(state.id, entry.change, derived),
    reason: error instanceof Error && error.message.trim() !== '' ? error.message : FALLBACK_REASON,
  };
  emit(store);
}

function failureTitle(id: string, change: IssueChange, derived: DerivedState): string {
  if ('status' in change) return `${id} is back in ${derived.status.name}`;
  if ('priority' in change) return `${id}’s priority is back to ${PRIORITY_LABELS[derived.priority]}`;
  return `${id} is back to ${derived.assignee?.name ?? 'unassigned'}`;
}

function cancelBeforeWrite(queryClient: QueryClient, state: IssueQueueState, entry: QueueEntry, current: IssueStatus): void {
  void queryClient.cancelQueries({ queryKey: issueKeyFor(state.prefix, state.id), exact: true });
  void queryClient.cancelQueries({ queryKey: issuesKeyFor(state.prefix), exact: true });
  const nextStatus = entry.status ?? current;
  if (isOpen(nextStatus.category) !== isOpen(current.category)) {
    void queryClient.cancelQueries({ queryKey: [...PROJECTS_KEY, state.prefix], exact: true });
    void queryClient.cancelQueries({ queryKey: PROJECTS_KEY, exact: true });
  }
}

function invalidateMissing(
  queryClient: QueryClient,
  state: IssueQueueState,
  confirmedOpenChanged: boolean,
  refreshed: { project: boolean; projects: boolean } = { project: false, projects: false },
): void {
  const issueKey = issueKeyFor(state.prefix, state.id);
  const issuesKey = issuesKeyFor(state.prefix);
  const projectKey = [...PROJECTS_KEY, state.prefix];
  if (!state.base.hadIssue || !queryClient.getQueryData(issueKey)) void queryClient.invalidateQueries({ queryKey: issueKey, exact: true });
  if (!state.base.hadIssues || !queryClient.getQueryData(issuesKey)) void queryClient.invalidateQueries({ queryKey: issuesKey, exact: true });
  if (confirmedOpenChanged) {
    if (refreshed.project || !state.base.hadProject || !queryClient.getQueryData(projectKey)) {
      void queryClient.invalidateQueries({ queryKey: projectKey, exact: true });
    }
    if (refreshed.projects || !state.base.hadProjects || !queryClient.getQueryData(PROJECTS_KEY)) {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true });
    }
  }
}

function invalidateAfterUnreachable(queryClient: QueryClient, state: IssueQueueState): void {
  void queryClient.invalidateQueries({ queryKey: issueKeyFor(state.prefix, state.id), exact: true });
  void queryClient.invalidateQueries({ queryKey: issuesKeyFor(state.prefix), exact: true });
  void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, state.prefix], exact: true });
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true });
}

/** Sends the failed change again, after the notice's Try again. It joins the end of the issue's queue. */
export function retryFailedIssueChange(queryClient: QueryClient, prefix: string, issueId: string): Promise<boolean> | undefined {
  const store = storeOf(queryClient);
  const state = store.queues.get(queueKey(prefix, issueId));
  const failed = state?.failed;
  if (!state || !failed || state.aborted) return undefined;
  state.failed = undefined;
  clearNoticeFor(store, prefix, issueId);
  let newBase = false;
  if (state.pending.length === 0) {
    const base = captureBase(queryClient, prefix, issueId);
    if (base) {
      state.base = base;
      resetTrackingFromBase(state);
      newBase = true;
    }
  }
  if (newBase) {
    rememberListStatuses(store, prefix, queryClient.getQueryData<ProjectIssues>(issuesKeyFor(prefix)));
    captureRawOpenSnapshots(store, queryClient, state);
  }
  const entry = makeEntry({ change: failed.change, status: failed.status, assignee: failed.assignee }, nextToken(store));
  const current = deriveState(state.base, state.pending);
  store.writing += 1;
  try {
    cancelBeforeWrite(queryClient, state, entry, current.status);
  } finally {
    store.writing -= 1;
  }
  state.pending.push(entry);
  const next = deriveState(state.base, state.pending);
  ensureCacheSubscription(queryClient, store);
  reconcileState(queryClient, store, state, next);
  void processQueue(queryClient, state);
  return entry.promise;
}

/** Hides the failed-change notice, as its close button does. */
export function dismissFailedIssueChange(queryClient: QueryClient, prefix: string, issueId: string): void {
  const store = storeOf(queryClient);
  clearNoticeFor(store, prefix, issueId);
  const state = store.queues.get(queueKey(prefix, issueId));
  if (!state) return;
  state.failed = undefined;
  const key = queueKey(prefix, issueId);
  if (store.queues.get(key) === state && state.pending.length === 0 && !state.processing) store.queues.delete(key);
  stopIdleCacheSubscription(store);
}

/** Forgets every pending change, failed change and notice, so nothing carries over to another session. */
export function clearIssueChanges(queryClient: QueryClient): void {
  const store = stores.get(queryClient);
  if (!store) return;
  const hadAny = store.notice !== undefined || store.queues.size > 0;
  store.notice = undefined;
  for (const state of store.queues.values()) {
    state.aborted = true;
    state.failed = undefined;
    for (const entry of state.pending) entry.resolve(false);
    state.pending.length = 0;
  }
  store.queues.clear();
  store.cacheUnsubscribe?.();
  store.cacheUnsubscribe = undefined;
  if (hadAny) emit(store);
}

function clearNoticeFor(store: ChangeStore, prefix: string, issueId: string): void {
  if (store.notice?.prefix === prefix && store.notice.issueId === issueId) {
    store.notice = undefined;
    emit(store);
  }
}

/** The failed-change notice of this project, if one is showing. */
export function useFailedIssueChange(prefix: string): FailedChangeNotice | undefined {
  const queryClient = useQueryClient();
  const subscribe = useCallback((listener: () => void) => {
    const store = storeOf(queryClient);
    store.listeners.add(listener);
    return () => {
      store.listeners.delete(listener);
    };
  }, [queryClient]);
  const getSnapshot = useCallback(() => storeOf(queryClient).notice, [queryClient]);
  const notice = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return notice?.prefix === prefix ? notice : undefined;
}

/**
 * Puts a server answer into the issue, the list and board, the status counts and the project's open count
 * without an optimistic queue. Kept for callers that already have a complete saved issue.
 */
export async function applyIssueChange(queryClient: QueryClient, prefix: string, saved: SavedIssue): Promise<void> {
  const issueKey = issueKeyFor(prefix, saved.id);
  const issuesKey = issuesKeyFor(prefix);
  const oldIssue = queryClient.getQueryData<Issue>(issueKey);
  const oldIssues = queryClient.getQueryData<ProjectIssues>(issuesKey);
  const oldProject = queryClient.getQueryData<Project>([...PROJECTS_KEY, prefix]);
  const listedIn = oldIssues?.statuses.find((status) => status.issues.issues.some((issue) => issue.id === saved.id));
  const previousStatusId = oldIssue?.status.id ?? listedIn?.id;
  const previousCategory = oldIssue?.status.category ?? listedIn?.category;
  const status: IssueStatus = { id: saved.status.id, name: saved.status.name, color: saved.status.color, category: saved.status.category };
  const statusChanged = previousStatusId !== undefined && previousStatusId !== status.id;
  const item: ListedIssue = {
    id: saved.id,
    title: saved.title,
    priority: saved.priority,
    canDelete: saved.canDelete,
    assignee: saved.assignee,
  };
  const previousOpen = previousCategory !== undefined && isOpen(previousCategory);
  const nowOpen = isOpen(status.category);
  const openDelta = statusChanged && previousCategory !== undefined ? Number(nowOpen) - Number(previousOpen) : 0;
  await queryClient.cancelQueries({ queryKey: issueKey });
  await queryClient.cancelQueries({ queryKey: issuesKey });
  if (openDelta !== 0) await queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  notifyManager.batch(() => {
    queryClient.setQueryData<Issue>(issueKey, (old) => old && {
      ...old,
      title: saved.title,
      priority: saved.priority,
      assignee: saved.assignee,
      status,
    });
    queryClient.setQueryData<ProjectIssues>(issuesKey, (old) => old && applyListedChange(old, item, statusChanged ? previousStatusId : undefined, statusChanged ? status.id : undefined));
    if (openDelta !== 0) applyOpenCount(queryClient, prefix, oldProject?.id ?? oldIssues?.id, openDelta);
  });
  if (!oldIssue) void queryClient.invalidateQueries({ queryKey: issueKey });
  if (!oldIssues) void queryClient.invalidateQueries({ queryKey: issuesKey });
  if (openDelta !== 0) {
    if (!oldProject) void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix], exact: true });
    if (!queryClient.getQueryData(PROJECTS_KEY)) void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true });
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
