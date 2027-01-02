import { notifyManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { ChangeIssueMutation, Priority, StatusCategory } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Person } from './accounts.ts';
import { RequestError, type Api } from './api.ts';
import { issueKeyFor, type Issue } from './issue.ts';
import { issuesKeyFor, type ListedIssue, type ProjectIssues, type StatusWithIssues } from './issues.ts';
import { PROJECTS_KEY, type Project } from './projects.ts';
import { ACCOUNTS_KEY } from './session.ts';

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
  /** False when the list and board weren't loaded yet; then they are fetched again instead. */
  hasList: boolean;
  /** Where the issue was loaded, before any pending change. */
  place?: Place;
  /** The project's internal ID, when it was known, to find it among all projects. */
  projectId?: string;
}

interface DerivedState {
  status: IssueStatus;
  priority: Priority;
  assignee: IssueAssignee;
  place?: Place;
}

interface IssueQueueState {
  api: Api;
  prefix: string;
  id: string;
  base: BaseSnapshot;
  pending: QueueEntry[];
  failed?: QueueEntry;
  processing: boolean;
  /** The state last written into the caches. Each change applies only the difference to it. */
  current: DerivedState;
}

interface ChangeStore {
  notice?: FailedChangeNotice | undefined;
  listeners: Set<() => void>;
  queues: Map<string, IssueQueueState>;
  nextId: number;
}

const stores = new WeakMap<QueryClient, ChangeStore>();

function storeOf(queryClient: QueryClient): ChangeStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = { listeners: new Set(), queues: new Map(), nextId: 0 };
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
    hasList: issues !== undefined,
    place,
    projectId: project?.id ?? issues?.id,
  };
}

/** Applies the pending changes in order to the last confirmed state. */
function deriveState(base: BaseSnapshot, pending: readonly QueueEntry[]): DerivedState {
  let status = base.confirmed.status;
  let priority = base.confirmed.priority;
  let assignee = base.confirmed.assignee;
  let place = base.place;
  for (const entry of pending) {
    if (entry.status) {
      if (entry.status.id !== status.id) {
        status = entry.status;
        place = base.hasList ? { statusId: entry.status.id, index: 0 } : undefined;
      } else {
        status = entry.status;
      }
    } else if ('priority' in entry.change) {
      priority = entry.change.priority;
    } else {
      assignee = entry.assignee ?? null;
    }
  }
  return { status, priority, assignee, place };
}

const sameAssignee = (one: IssueAssignee, other: IssueAssignee) =>
  one?.email === other?.email && one?.name === other?.name;

const sameStatus = (one: IssueStatus, other: IssueStatus) =>
  one.id === other.id && one.name === other.name && one.color === other.color && one.category === other.category;

const samePlace = (one: Place | undefined, other: Place | undefined) =>
  one?.statusId === other?.statusId && one?.index === other?.index;

function sameDerived(one: DerivedState, other: DerivedState): boolean {
  return one.priority === other.priority
    && sameAssignee(one.assignee, other.assignee)
    && sameStatus(one.status, other.status)
    && samePlace(one.place, other.place);
}

/** Shows only what changed between two optimistic states, keeping the changes of other issues in place. */
function applyTransition(state: IssueQueueState, queryClient: QueryClient, previous: DerivedState, next: DerivedState): void {
  if (sameDerived(previous, next)) return;
  const issueKey = issueKeyFor(state.prefix, state.id);
  const issuesKey = issuesKeyFor(state.prefix);
  const previousStatusId = previous.status.id;
  const nextStatusId = next.status.id;
  const statusChanged = previousStatusId !== nextStatusId;
  const openDelta = Number(isOpen(next.status.category)) - Number(isOpen(previous.status.category));
  notifyManager.batch(() => {
    queryClient.setQueryData<Issue>(issueKey, (old) => old && {
      ...old,
      priority: next.priority,
      assignee: next.assignee,
      status: next.status,
    });
    if (state.base.hasList) {
      const item: ListedIssue = {
        id: state.id,
        title: state.base.confirmed.title,
        priority: next.priority,
        canDelete: state.base.confirmed.canDelete,
        assignee: next.assignee,
      };
      queryClient.setQueryData<ProjectIssues>(issuesKey, (old) => {
        if (!old) return old;
        const statuses = old.statuses.map((status) => {
          const existing = status.issues.issues;
          const without = existing.some((issue) => issue.id === state.id)
            ? existing.filter((issue) => issue.id !== state.id)
            : existing;
          let issues = without;
          if (next.place?.statusId === status.id) {
            const index = Math.min(next.place.index, without.length);
            issues = [...without.slice(0, index), item, ...without.slice(index)];
          }
          const countDelta = (status.id === nextStatusId ? 1 : 0) - (status.id === previousStatusId ? 1 : 0);
          const issueCount = Math.max(0, status.issueCount + (statusChanged ? countDelta : 0));
          const same = issueCount === status.issueCount
            && issues.length === existing.length
            && issues.every((issue, index) => issue === existing[index]);
          if (same) return status;
          return { ...status, issueCount, issues: { ...status.issues, issues } };
        });
        return { ...old, statuses };
      });
    }
    if (openDelta !== 0) {
      queryClient.setQueryData<Project>([...PROJECTS_KEY, state.prefix], (old) => old && {
        ...old,
        openIssueCount: Math.max(0, old.openIssueCount + openDelta),
      });
      queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((one) => (
        (state.base.projectId ? one.id === state.base.projectId : one.prefix === state.prefix.toUpperCase())
          ? { ...one, openIssueCount: Math.max(0, one.openIssueCount + openDelta) }
          : one
      )));
    }
  });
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
      current: deriveState(base, []),
    };
    store.queues.set(key, state);
  }
  const entry = makeEntry({ change, ...resolveChange(queryClient, prefix, change, options, state.base.confirmed.status) }, nextToken(store));
  cancelBeforeWrite(queryClient, state, entry);
  const previous = state.current;
  state.pending.push(entry);
  const next = deriveState(state.base, state.pending);
  applyTransition(state, queryClient, previous, next);
  state.current = next;
  void processQueue(queryClient, state);
  return entry.promise;
}

async function processQueue(queryClient: QueryClient, state: IssueQueueState): Promise<void> {
  if (state.processing) return;
  state.processing = true;
  const store = storeOf(queryClient);
  try {
    while (state.pending.length > 0) {
      const entry = state.pending[0];
      if (!entry) break;
      let saved: SavedIssue;
      try {
        const answer = await state.api.query(ChangeIssue, { id: state.id, ...entry.change });
        saved = answer.changeIssue;
      } catch (error) {
        state.pending.shift();
        const previous = state.current;
        const next = deriveState(state.base, state.pending);
        applyTransition(state, queryClient, previous, next);
        state.current = next;
        showFailure(store, state, entry, error, next);
        entry.resolve(false);
        if (error instanceof RequestError && error.failure === 'unreachable') invalidateAfterUnreachable(queryClient, state);
        else invalidateMissing(queryClient, state, false);
        continue;
      }
      state.pending.shift();
      const previousState = state.current;
      const previousConfirmed = state.base.confirmed;
      const savedIssueStatus = savedStatus(saved, previousConfirmed.status);
      if (savedIssueStatus.id !== previousConfirmed.status.id && state.base.hasList) {
        state.base.place = { statusId: savedIssueStatus.id, index: 0 };
      }
      const confirmedOpenChanged = Number(isOpen(savedIssueStatus.category)) - Number(isOpen(previousConfirmed.status.category)) !== 0;
      state.base.confirmed = {
        title: saved.title,
        priority: saved.priority,
        canDelete: saved.canDelete,
        assignee: saved.assignee,
        status: savedIssueStatus,
      };
      const next = deriveState(state.base, state.pending);
      applyTransition(state, queryClient, previousState, next);
      state.current = next;
      entry.resolve(true);
      invalidateMissing(queryClient, state, confirmedOpenChanged);
    }
  } finally {
    state.processing = false;
    if (state.pending.length === 0 && !state.failed) store.queues.delete(queueKey(state.prefix, state.id));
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
      if (oldState.pending.length === 0 && !oldState.processing) store.queues.delete(queueKey(oldState.prefix, oldState.id));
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

function cancelBeforeWrite(queryClient: QueryClient, state: IssueQueueState, entry: QueueEntry): void {
  void queryClient.cancelQueries({ queryKey: issueKeyFor(state.prefix, state.id), exact: true });
  void queryClient.cancelQueries({ queryKey: issuesKeyFor(state.prefix), exact: true });
  const nextStatus = entry.status ?? state.current.status;
  if (isOpen(nextStatus.category) !== isOpen(state.base.confirmed.status.category)) {
    void queryClient.cancelQueries({ queryKey: [...PROJECTS_KEY, state.prefix], exact: true });
    void queryClient.cancelQueries({ queryKey: PROJECTS_KEY, exact: true });
  }
}

function invalidateMissing(queryClient: QueryClient, state: IssueQueueState, confirmedOpenChanged: boolean): void {
  const issueKey = issueKeyFor(state.prefix, state.id);
  const issuesKey = issuesKeyFor(state.prefix);
  const projectKey = [...PROJECTS_KEY, state.prefix];
  if (!state.base.hadIssue || !queryClient.getQueryData(issueKey)) void queryClient.invalidateQueries({ queryKey: issueKey, exact: true });
  if (!state.base.hadIssues || !queryClient.getQueryData(issuesKey)) void queryClient.invalidateQueries({ queryKey: issuesKey, exact: true });
  if (confirmedOpenChanged) {
    if (!state.base.hadProject || !queryClient.getQueryData(projectKey)) {
      void queryClient.invalidateQueries({ queryKey: projectKey, exact: true });
    }
    if (!state.base.hadProjects || !queryClient.getQueryData(PROJECTS_KEY)) {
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
  if (!state || !failed) return undefined;
  state.failed = undefined;
  clearNoticeFor(store, prefix, issueId);
  if (state.pending.length === 0) {
    const base = captureBase(queryClient, prefix, issueId);
    if (base) {
      state.base = base;
      state.current = deriveState(base, []);
    }
  }
  const entry = makeEntry({ change: failed.change, status: failed.status, assignee: failed.assignee }, nextToken(store));
  cancelBeforeWrite(queryClient, state, entry);
  const previous = state.current;
  state.pending.push(entry);
  const next = deriveState(state.base, state.pending);
  applyTransition(state, queryClient, previous, next);
  state.current = next;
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
  if (state.pending.length === 0 && !state.processing) store.queues.delete(queueKey(prefix, issueId));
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
