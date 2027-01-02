import { notifyManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import type { ChangeIssueMutation, Priority, StatusCategory } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { ACCOUNTS_KEY, type Person } from './accounts.ts';
import { RequestError, type Api } from './api.ts';
import { issueKeyFor, type Issue } from './issue.ts';
import { issuesKeyFor, type ListedIssue, type ProjectIssues, type StatusWithIssues } from './issues.ts';
import { isProjectSnapshotWrite } from './project-snapshot-write.ts';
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
interface IssueChangeOptions {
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
interface FailedChangeNotice {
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
  /** Whether a fresh server snapshot of each project query arrived while changes were pending. */
  projectRefreshed: boolean;
  projectsRefreshed: boolean;
}

/** The two project caches whose open-issue counts the ledger maintains. */
type OpenKind = 'single' | 'list';

interface OpenEntry {
  /** Whether the confirmed base says the issue is open. */
  confirmedOpen: boolean;
  /** Whether the issue's optimistic state (confirmed plus pending changes) is open. */
  desiredOpen: boolean;
  /** Whether the latest project snapshot counts this issue as open. */
  snapshotOpen: boolean;
  /** Set when a pending change, not the confirmed state, established the snapshot's issue state. */
  assumed: boolean;
  /** Sequence of the latest confirmed open-state change. */
  confirmedSeq: number;
  /** Sequence of the confirmed change already taken to be reflected in the snapshot. */
  snapshotSeq: number;
  /** Changes to this issue's queue since this sequence can use later snapshot movement as evidence. */
  sinceSeq: number;
}

/** A server snapshot's count movement not explained by confirmed changes known to predate it. */
interface OpenMovement {
  seq: number;
  delta: number;
  consumed: boolean;
}

interface OpenLedger {
  prefix: string;
  kind: OpenKind;
  /** The latest raw server count, without local corrections. */
  serverCount?: number;
  projectId?: string;
  entries: Map<string, OpenEntry>;
  movements: OpenMovement[];
}

interface ChangeStore {
  notice?: FailedChangeNotice | undefined;
  listeners: Set<() => void>;
  queues: Map<string, IssueQueueState>;
  nextId: number;
  nextSeq: number;
  writing: number;
  cacheUnsubscribe?: (() => void) | undefined;
  /** The last list statuses seen, so a manual write can be told apart from another change to the count. */
  listStatuses: Map<string, Map<string, StatusWithIssues>>;
  /** Shared open-count ledgers, so project-wide changes are never attributed to one queue. */
  ledgers: Map<string, OpenLedger>;
  /** When each project query's latest fetch started. */
  fetchStarts: Map<string, number>;
}

const stores = new WeakMap<QueryClient, ChangeStore>();

function storeOf(queryClient: QueryClient): ChangeStore {
  let store = stores.get(queryClient);
  if (!store) {
    store = {
      listeners: new Set(),
      queues: new Map(),
      nextId: 0,
      nextSeq: 0,
      writing: 0,
      listStatuses: new Map(),
      ledgers: new Map(),
      fetchStarts: new Map(),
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
    if (event.type !== 'updated') return;
    if (event.action.type === 'fetch') {
      store.fetchStarts.set(event.query.queryHash, ++store.nextSeq);
      return;
    }
    if (store.writing > 0) return;
    if (event.action.type !== 'success' && event.action.type !== 'setState') return;
    // Only a finished query fetch carries data that the server confirmed. `setQueryData` writes mark
    // themselves as manual, so an optimistic write or an old cached value can't replace the base.
    const confirmed = event.action.type === 'success' && !event.action.manual;
    const fetchSeq = confirmed ? store.fetchStarts.get(event.query.queryHash) ?? 0 : store.nextSeq;
    handleCacheChange(queryClient, store, event.query.queryKey as readonly unknown[], confirmed, fetchSeq);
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

const OPEN_KINDS: readonly OpenKind[] = ['single', 'list'];

const ledgerKey = (prefix: string, kind: OpenKind) => `${prefix}\0${kind}`;

function ledgerFor(store: ChangeStore, prefix: string, kind: OpenKind): OpenLedger {
  const key = ledgerKey(prefix, kind);
  let ledger = store.ledgers.get(key);
  if (!ledger) {
    ledger = { prefix, kind, entries: new Map(), movements: [] };
    store.ledgers.set(key, ledger);
  }
  return ledger;
}

function listedProject(projects: readonly Project[] | undefined, prefix: string, projectId?: string): Project | undefined {
  if (!projects) return undefined;
  return projects.find((project) => (projectId ? project.id === projectId : project.prefix === prefix.toUpperCase()));
}

function cachedOpenCount(queryClient: QueryClient, prefix: string, kind: OpenKind, projectId?: string): number | undefined {
  if (kind === 'single') return queryClient.getQueryData<Project>([...PROJECTS_KEY, prefix])?.openIssueCount;
  return listedProject(queryClient.getQueryData<Project[]>(PROJECTS_KEY), prefix, projectId)?.openIssueCount;
}

function entryContribution(entry: OpenEntry): number {
  return Number(entry.desiredOpen) - Number(entry.snapshotOpen);
}

function ledgerContribution(ledger: OpenLedger): number {
  let total = 0;
  for (const entry of ledger.entries.values()) total += entryContribution(entry);
  return total;
}

function hasActiveQueueForPrefix(store: ChangeStore, prefix: string): boolean {
  for (const state of store.queues.values()) {
    if (!state.aborted && state.prefix === prefix && (state.pending.length > 0 || state.failed !== undefined)) return true;
  }
  return false;
}

function forgetLedgerIfIdle(store: ChangeStore, prefix: string): void {
  if (hasActiveQueueForPrefix(store, prefix)) return;
  for (const kind of OPEN_KINDS) store.ledgers.delete(ledgerKey(prefix, kind));
}

/** Starts tracking a queue's issue in both project ledgers, keeping any snapshot state already known. */
function prepareOpenTracking(queryClient: QueryClient, store: ChangeStore, state: IssueQueueState): void {
  const open = isOpen(state.base.confirmed.status.category);
  const seq = ++store.nextSeq;
  for (const kind of OPEN_KINDS) {
    const ledger = ledgerFor(store, state.prefix, kind);
    if (state.base.projectId) ledger.projectId ??= state.base.projectId;
    if (ledger.serverCount === undefined) {
      const count = cachedOpenCount(queryClient, state.prefix, kind, ledger.projectId);
      if (count !== undefined) ledger.serverCount = count;
    }
    const existing = ledger.entries.get(state.id);
    if (!existing) {
      ledger.entries.set(state.id, {
        confirmedOpen: open,
        desiredOpen: open,
        snapshotOpen: open,
        assumed: false,
        confirmedSeq: 0,
        snapshotSeq: 0,
        sinceSeq: seq,
      });
    } else if (state.pending.length === 0) {
      confirmEntryOpen(ledger, existing, open, () => seq, true);
      existing.desiredOpen = open;
      existing.sinceSeq = seq;
    }
  }
}

function syncOpenEntry(store: ChangeStore, state: IssueQueueState, desired: DerivedState): void {
  const confirmedOpen = isOpen(state.base.confirmed.status.category);
  const desiredOpen = isOpen(desired.status.category);
  for (const kind of OPEN_KINDS) {
    const ledger = store.ledgers.get(ledgerKey(state.prefix, kind));
    if (!ledger) continue;
    let entry = ledger.entries.get(state.id);
    if (!entry) {
      entry = {
        confirmedOpen,
        desiredOpen,
        snapshotOpen: confirmedOpen,
        assumed: false,
        confirmedSeq: 0,
        snapshotSeq: 0,
        sinceSeq: store.nextSeq,
      };
      ledger.entries.set(state.id, entry);
    } else {
      entry.confirmedOpen = confirmedOpen;
      entry.desiredOpen = desiredOpen;
    }
  }
}

/** Rewrites both project caches from the latest server count plus every queue's correction. */
function writeOpenCounts(queryClient: QueryClient, store: ChangeStore, prefix: string): void {
  for (const kind of OPEN_KINDS) {
    const ledger = store.ledgers.get(ledgerKey(prefix, kind));
    if (!ledger || ledger.serverCount === undefined) continue;
    const count = Math.max(0, ledger.serverCount + ledgerContribution(ledger));
    if (kind === 'single') {
      const key = [...PROJECTS_KEY, prefix];
      if (queryClient.getQueryData<Project>(key)?.openIssueCount !== count) {
        queryClient.setQueryData<Project>(key, (old) => old && { ...old, openIssueCount: count });
      }
    } else {
      const projects = queryClient.getQueryData<Project[]>(PROJECTS_KEY);
      const listed = listedProject(projects, prefix, ledger.projectId);
      if (listed && listed.openIssueCount !== count) {
        queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((project) => (
          listedProject([project], prefix, ledger.projectId) ? { ...project, openIssueCount: count } : project
        )));
      }
    }
  }
}

interface SnapshotChange {
  entry: OpenEntry;
  delta: number;
  apply: () => void;
}

/**
 * Attributes a snapshot's count movement to same-direction entry changes, splitting a larger movement
 * when it covers only some of them. Whatever remains is left for another snapshot to explain.
 */
function matchSnapshotChanges(remaining: number, changes: readonly SnapshotChange[]): number {
  if (remaining === 0) return 0;
  const direction = Math.sign(remaining);
  let needed = Math.abs(remaining);
  for (const change of changes) {
    if (needed === 0) break;
    if (Math.sign(change.delta) !== direction) continue;
    const size = Math.abs(change.delta);
    if (size > needed) continue;
    change.apply();
    needed -= size;
  }
  return direction * needed;
}

/** Applies a fresh server snapshot without guessing which pending changes it might already include. */
function applyOpenSnapshot(store: ChangeStore, ledger: OpenLedger, count: number, fetchSeq: number): void {
  const oldCount = ledger.serverCount;
  const hasBaseline = oldCount !== undefined;
  let remaining = oldCount === undefined ? 0 : count - oldCount;
  const entries = [...ledger.entries.values()];
  for (const entry of entries) {
    if (entry.confirmedSeq > entry.snapshotSeq && entry.confirmedSeq <= fetchSeq) {
      const change = Number(entry.confirmedOpen) - Number(entry.snapshotOpen);
      if (hasBaseline) remaining -= change;
      entry.snapshotOpen = entry.confirmedOpen;
      entry.assumed = false;
      entry.snapshotSeq = entry.confirmedSeq;
    }
  }
  const eligible = (entry: OpenEntry) => fetchSeq > entry.sinceSeq;
  const uncertain: SnapshotChange[] = [];
  for (const entry of entries) {
    if (entry.confirmedSeq <= entry.snapshotSeq || entry.confirmedSeq <= fetchSeq || !eligible(entry)) continue;
    const change = Number(entry.confirmedOpen) - Number(entry.snapshotOpen);
    if (change === 0) {
      entry.assumed = false;
      entry.snapshotSeq = entry.confirmedSeq;
      continue;
    }
    uncertain.push({
      entry,
      delta: change,
      apply: () => {
        entry.snapshotOpen = entry.confirmedOpen;
        entry.assumed = false;
        entry.snapshotSeq = entry.confirmedSeq;
      },
    });
  }
  if (hasBaseline) {
    uncertain.sort((one, other) => one.entry.confirmedSeq - other.entry.confirmedSeq);
    remaining = matchSnapshotChanges(remaining, uncertain);
    const pending: SnapshotChange[] = [];
    for (const entry of entries) {
      if (entry.desiredOpen === entry.confirmedOpen || !eligible(entry)) continue;
      const change = Number(entry.desiredOpen) - Number(entry.snapshotOpen);
      if (change === 0) continue;
      pending.push({
        entry,
        delta: change,
        apply: () => {
          entry.snapshotOpen = entry.desiredOpen;
          entry.assumed = true;
        },
      });
    }
    remaining = matchSnapshotChanges(remaining, pending);
  }
  ledger.serverCount = count;
  if (remaining !== 0 && fetchSeq > 0) {
    ledger.movements.push({ seq: fetchSeq, delta: remaining, consumed: false });
  }
  ledger.movements = ledger.movements.filter((movement) => !movement.consumed);
}

function matchMovements(ledger: OpenLedger, sinceSeq: number, delta: number): boolean {
  if (delta === 0) return false;
  const eligible = ledger.movements.filter((movement) => !movement.consumed && movement.seq > sinceSeq);
  if (eligible.length === 0) return false;
  const total = eligible.reduce((sum, movement) => sum + movement.delta, 0);
  if (total === delta) {
    for (const movement of eligible) movement.consumed = true;
    return true;
  }
  const one = eligible.find((movement) => movement.delta === delta);
  if (one) {
    one.consumed = true;
    return true;
  }
  const direction = Math.sign(delta);
  const matching = eligible.filter((movement) => Math.sign(movement.delta) === direction);
  const available = matching.reduce((sum, movement) => sum + Math.abs(movement.delta), 0);
  if (available < Math.abs(delta)) return false;
  let remaining = Math.abs(delta);
  for (const movement of matching) {
    if (remaining === 0) break;
    const take = Math.min(Math.abs(movement.delta), remaining);
    movement.delta -= direction * take;
    remaining -= take;
    if (movement.delta === 0) movement.consumed = true;
  }
  return true;
}

function matchOpenMovement(ledger: OpenLedger, entry: OpenEntry, delta: number): boolean {
  return matchMovements(ledger, entry.sinceSeq, delta);
}

/** Records a confirmed open-state change in an entry, using snapshot evidence only for this issue. */
function confirmEntryOpen(
  ledger: OpenLedger,
  entry: OpenEntry,
  nextOpen: boolean,
  nextSeq: () => number,
  fromSnapshot: boolean,
): void {
  if (entry.confirmedOpen !== nextOpen) {
    const seq = nextSeq();
    const delta = Number(nextOpen) - Number(entry.confirmedOpen);
    entry.confirmedOpen = nextOpen;
    entry.confirmedSeq = seq;
    entry.assumed = false;
    if (entry.snapshotOpen === nextOpen) {
      entry.snapshotSeq = seq;
    } else if (matchOpenMovement(ledger, entry, delta)) {
      entry.snapshotOpen = nextOpen;
      entry.snapshotSeq = seq;
    }
  } else if (fromSnapshot && entry.assumed) {
    entry.snapshotOpen = nextOpen;
    entry.assumed = false;
    entry.snapshotSeq = entry.confirmedSeq;
  }
}

/** Records a confirmed open-state change in both ledgers, using snapshot evidence only for this issue. */
function confirmOpenStatus(store: ChangeStore, state: IssueQueueState, status: IssueStatus, fromSnapshot: boolean): void {
  const nextOpen = isOpen(status.category);
  let seq: number | undefined;
  for (const kind of OPEN_KINDS) {
    const ledger = store.ledgers.get(ledgerKey(state.prefix, kind));
    if (!ledger) continue;
    let entry = ledger.entries.get(state.id);
    if (!entry) {
      entry = {
        confirmedOpen: nextOpen,
        desiredOpen: nextOpen,
        snapshotOpen: nextOpen,
        assumed: false,
        confirmedSeq: 0,
        snapshotSeq: 0,
        sinceSeq: store.nextSeq,
      };
      ledger.entries.set(state.id, entry);
    }
    confirmEntryOpen(ledger, entry, nextOpen, () => (seq ??= ++store.nextSeq), fromSnapshot);
  }
}

/** A refused change never reached the server, so a snapshot assumption it caused can be undone. */
function undoAssumedSnapshots(store: ChangeStore, state: IssueQueueState): void {
  for (const kind of OPEN_KINDS) {
    const entry = store.ledgers.get(ledgerKey(state.prefix, kind))?.entries.get(state.id);
    if (!entry?.assumed) continue;
    entry.snapshotOpen = entry.confirmedOpen;
    entry.assumed = false;
    entry.snapshotSeq = entry.confirmedSeq;
  }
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
    forgetLedgerIfIdle(store, state.prefix);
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

function hasActiveQueueForIssue(store: ChangeStore, prefix: string, id: string): boolean {
  const state = store.queues.get(queueKey(prefix, id));
  return state !== undefined && !state.aborted && (state.pending.length > 0 || state.failed !== undefined);
}

interface SettledChange {
  entry: OpenEntry;
  nextOpen: boolean;
  seq: number;
  delta: number;
}

/** Attributes settled changes from one snapshot to aggregate movements, splitting them when needed. */
function matchSettledChanges(ledger: OpenLedger, changes: readonly SettledChange[]): void {
  const pending = changes.filter((change) => change.entry.snapshotOpen !== change.nextOpen);
  if (pending.length === 0) return;
  const mark = (items: readonly SettledChange[]): void => {
    for (const change of items) {
      change.entry.snapshotOpen = change.nextOpen;
      change.entry.snapshotSeq = change.seq;
    }
  };
  const combined = pending.reduce((sum, change) => sum + change.delta, 0);
  if (combined !== 0) {
    const sinceSeq = Math.max(...pending.map((change) => change.entry.sinceSeq));
    if (matchMovements(ledger, sinceSeq, combined)) {
      mark(pending);
      return;
    }
  }
  const positive = pending.filter((change) => change.delta > 0);
  const negative = pending.filter((change) => change.delta < 0);
  if (positive.length > 0 && negative.length > 0) {
    const saved = ledger.movements.map((movement) => ({ ...movement }));
    const positiveSeq = Math.max(...positive.map((change) => change.entry.sinceSeq));
    const negativeSeq = Math.max(...negative.map((change) => change.entry.sinceSeq));
    const positiveDelta = positive.reduce((sum, change) => sum + change.delta, 0);
    const negativeDelta = negative.reduce((sum, change) => sum + change.delta, 0);
    if (matchMovements(ledger, positiveSeq, positiveDelta) && matchMovements(ledger, negativeSeq, negativeDelta)) {
      mark(pending);
      return;
    }
    ledger.movements = saved;
  }
  const ordered = [...pending].sort((one, other) => other.entry.sinceSeq - one.entry.sinceSeq);
  for (const change of ordered) {
    if (matchMovements(ledger, change.entry.sinceSeq, change.delta)) mark([change]);
  }
}

/** Reconciles entries for finished issues from a confirmed issue or list snapshot while their ledger is alive. */
function reconcileSettledSnapshot(
  queryClient: QueryClient,
  store: ChangeStore,
  key: readonly unknown[],
  confirmed: boolean,
): void {
  if (!confirmed) return;
  const offset = PROJECTS_KEY.length;
  if (!sameOrdinalKey(key.slice(0, offset), PROJECTS_KEY)) return;
  const prefix = key[offset];
  if (typeof prefix !== 'string') return;
  if (!OPEN_KINDS.some((kind) => store.ledgers.has(ledgerKey(prefix, kind)))) return;
  const updates = new Map<string, IssueStatus>();
  const issueId = key[offset + 2];
  if (key[offset + 1] === 'issue' && typeof issueId === 'string' && key.length === offset + 3) {
    const issue = queryClient.getQueryData<Issue>(key);
    if (issue) updates.set(issueId, issue.status);
  } else if (key[offset + 1] === 'issues' && key.length === offset + 2) {
    const issues = queryClient.getQueryData<ProjectIssues>(key);
    if (!issues) return;
    const ids = new Set<string>();
    for (const kind of OPEN_KINDS) {
      for (const id of store.ledgers.get(ledgerKey(prefix, kind))?.entries.keys() ?? []) ids.add(id);
    }
    for (const id of ids) {
      if (hasActiveQueueForIssue(store, prefix, id)) continue;
      const location = findLocation(issues, id);
      if (location) updates.set(id, toIssueStatus(location.status));
    }
  } else {
    return;
  }
  const changes = new Map<OpenKind, SettledChange[]>();
  let touched = false;
  for (const [id, status] of updates) {
    if (hasActiveQueueForIssue(store, prefix, id)) continue;
    const nextOpen = isOpen(status.category);
    let seq: number | undefined;
    for (const kind of OPEN_KINDS) {
      const ledger = store.ledgers.get(ledgerKey(prefix, kind));
      const entry = ledger?.entries.get(id);
      if (!ledger || !entry) continue;
      if (entry.confirmedOpen !== nextOpen) {
        if (seq === undefined) seq = ++store.nextSeq;
        const changeSeq = seq;
        const delta = Number(nextOpen) - Number(entry.confirmedOpen);
        entry.confirmedOpen = nextOpen;
        entry.confirmedSeq = changeSeq;
        entry.assumed = false;
        if (entry.snapshotOpen === nextOpen) {
          entry.snapshotSeq = changeSeq;
        } else {
          const list = changes.get(kind) ?? [];
          list.push({ entry, nextOpen, seq: changeSeq, delta });
          changes.set(kind, list);
        }
      } else if (entry.assumed) {
        entry.snapshotOpen = nextOpen;
        entry.assumed = false;
        entry.snapshotSeq = entry.confirmedSeq;
      }
      entry.desiredOpen = nextOpen;
      touched = true;
    }
  }
  for (const kind of OPEN_KINDS) {
    const list = changes.get(kind);
    if (!list) continue;
    const ledger = store.ledgers.get(ledgerKey(prefix, kind));
    if (ledger) matchSettledChanges(ledger, list);
  }
  if (!touched) return;
  store.writing += 1;
  try {
    notifyManager.batch(() => {
      writeOpenCounts(queryClient, store, prefix);
    });
  } finally {
    store.writing -= 1;
  }
}

function handleCacheChange(
  queryClient: QueryClient,
  store: ChangeStore,
  key: readonly unknown[],
  confirmed: boolean,
  fetchSeq: number,
): void {
  const projectSnapshot = isProjectSnapshotWrite(queryClient);
  const matching: Array<{ state: IssueQueueState; kind: CacheKind }> = [];
  for (const state of store.queues.values()) {
    if (state.aborted) continue;
    const kind = cacheKindOf(state, key);
    if (!kind) continue;
    const projectKind = kind === 'project' || kind === 'projects';
    const freshProject = projectSnapshot && projectKind;
    if (state.pending.length === 0) {
      const manualProjectWrite = state.failed !== undefined && projectKind;
      if ((!confirmed && !freshProject && !manualProjectWrite) || !state.failed) continue;
    }
    matching.push({ state, kind });
  }
  if (matching.length === 0) {
    reconcileSettledSnapshot(queryClient, store, key, confirmed);
    return;
  }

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

  const projectStates = new Map<string, IssueQueueState>();
  const projectsStates = new Map<string, IssueQueueState>();
  for (const { state, kind } of matching) {
    if (kind === 'project') projectStates.set(state.prefix, state);
    if (kind === 'projects') projectsStates.set(state.prefix, state);
  }
  const applyProjectCount = (state: IssueQueueState, kind: OpenKind, count: number | undefined): void => {
    const ledger = ledgerFor(store, state.prefix, kind);
    if (state.base.projectId) ledger.projectId ??= state.base.projectId;
    if (kind === 'single') {
      const project = queryClient.getQueryData<Project>([...PROJECTS_KEY, state.prefix]);
      if (project) ledger.projectId ??= project.id;
    } else {
      const project = listedProject(queryClient.getQueryData<Project[]>(PROJECTS_KEY), state.prefix, ledger.projectId ?? state.base.projectId);
      if (project) ledger.projectId ??= project.id;
    }
    if (count === undefined) return;
    if (confirmed || projectSnapshot) {
      applyOpenSnapshot(store, ledger, count, projectSnapshot && !confirmed ? store.nextSeq : fetchSeq);
    } else {
      ledger.serverCount = count - ledgerContribution(ledger);
    }
  };
  for (const [prefix, state] of projectStates) {
    const project = queryClient.getQueryData<Project>([...PROJECTS_KEY, prefix]);
    applyProjectCount(state, 'single', project?.openIssueCount);
    if (confirmed || projectSnapshot) {
      for (const other of matching) {
        if (other.kind === 'project' && other.state.prefix === prefix) other.state.projectRefreshed = true;
      }
    }
  }
  for (const [prefix, state] of projectsStates) {
    const project = listedProject(queryClient.getQueryData<Project[]>(PROJECTS_KEY), prefix, state.base.projectId);
    applyProjectCount(state, 'list', project?.openIssueCount);
    if (confirmed || projectSnapshot) {
      for (const other of matching) {
        if (other.kind === 'projects' && other.state.prefix === prefix) other.state.projectsRefreshed = true;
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
          confirmOpenStatus(store, state, issue.status, true);
          if (issue.status.id !== previous.id || issue.status.category !== previous.category) {
            state.projectRefreshed = false;
            state.projectsRefreshed = false;
          }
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
            confirmOpenStatus(store, state, status, true);
            if (status.id !== previous.id || status.category !== previous.category) {
              state.projectRefreshed = false;
              state.projectsRefreshed = false;
            }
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
    }
    if (kind === 'projects') {
      if (queryClient.getQueryData<Project[]>(PROJECTS_KEY)) state.base.hadProjects = true;
    }
    // A manual project write while a change is already failed only changes the raw snapshot; don't
    // overwrite other caches that someone refreshed by hand from the stale confirmed base.
    if (state.pending.length === 0 && !confirmed && !projectSnapshot) continue;
    const derived = deriveState(state.base, state.pending);
    reconcileState(queryClient, store, state, derived);
    if (confirmed && state.failed && (kind === 'issue' || kind === 'list')) {
      syncFailureAfterConfirmedChange(store, state, deriveState(state.base, state.pending));
    }
  }
  reconcileSettledSnapshot(queryClient, store, key, confirmed);
  if (listPrefix) rememberListStatuses(store, listPrefix, queryClient.getQueryData<ProjectIssues>(issuesKeyFor(listPrefix)));
}

const resetTrackingFromBase = (state: IssueQueueState): void => {
  state.listCounts.clear();
  state.projectRefreshed = false;
  state.projectsRefreshed = false;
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
      syncOpenEntry(store, state, desired);
      writeOpenCounts(queryClient, store, state.prefix);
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
      projectRefreshed: false,
      projectsRefreshed: false,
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
    prepareOpenTracking(queryClient, store, state);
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
        const projectRefreshed = state.projectRefreshed;
        const projectsRefreshed = state.projectsRefreshed;
        state.pending.shift();
        if (!(error instanceof RequestError && error.failure === 'unreachable')) undoAssumedSnapshots(store, state);
        const next = deriveState(state.base, state.pending);
        reconcileState(queryClient, store, state, next);
        showFailure(store, state, entry, error, next);
        entry.resolve(false);
        if (error instanceof RequestError && error.failure === 'unreachable') invalidateAfterUnreachable(queryClient, state);
        else {
          invalidateMissing(queryClient, state, false);
          if (projectRefreshed) void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, state.prefix], exact: true });
          if (projectsRefreshed) void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY, exact: true });
        }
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
        confirmOpenStatus(store, state, savedIssueStatus, false);
        if (savedIssueStatus.id !== previousConfirmed.status.id || savedIssueStatus.category !== previousConfirmed.status.category) {
          state.projectRefreshed = false;
          state.projectsRefreshed = false;
        }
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
        forgetLedgerIfIdle(store, state.prefix);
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
        forgetLedgerIfIdle(store, oldState.prefix);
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
    prepareOpenTracking(queryClient, store, state);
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
  if (store.queues.get(key) === state && state.pending.length === 0 && !state.processing) {
    store.queues.delete(key);
    forgetLedgerIfIdle(store, prefix);
  }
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
  store.ledgers.clear();
  store.fetchStarts.clear();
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

