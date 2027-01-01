import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { changeIssue } from './change-issue.ts';
import { createIssue } from './create-issue.ts';
import { issues } from './issues-tables.ts';
import { countOpenIssues } from './issues.ts';
import { PART_SIZE } from './list-issues.ts';
import { moveIssue } from './move-issue.ts';
import { reopenIssue } from './reopen-issue.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const LONG_AGO = new Date('2026-01-01');
let headers: Record<string, string>;
let ada: Account;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const [found] = await database.select().from(accounts).where(eq(accounts.email, ADA.email));
  if (!found) throw new Error('Setup made no account');
  ada = found;
  await database.insert(projects).values({ id: 'SIS', name: 'SIS', color: 'blue', prefix: 'SIS', createdAt: LONG_AGO });
  await database.insert(statuses).values([
    { id: 'backlog', projectId: 'SIS', name: 'Inbox', category: 'not_started', color: 'gray', position: 0, isBacklog: true },
    { id: 'todo', projectId: 'SIS', name: 'To do', category: 'not_started', color: 'gray', position: 1, isBacklog: false },
    { id: 'doing', projectId: 'SIS', name: 'In progress', category: 'active', color: 'yellow', position: 2, isBacklog: false },
    { id: 'done', projectId: 'SIS', name: 'Done', category: 'done', color: 'green', position: 3, isBacklog: false },
    { id: 'canceled', projectId: 'SIS', name: 'Canceled', category: 'canceled', color: 'red', position: 4, isBacklog: false },
    { id: 'duplicate', projectId: 'SIS', name: 'Duplicate', category: 'canceled', color: 'gray', position: 5, isBacklog: false },
  ]);
});

const create = (status = 'todo', title = 'Push the boulder') =>
  createIssue(database, ada, { project: 'SIS', title, status });

interface Answer {
  data?: {
    changeIssue?: { id: string; status: { id: string }; cancellationReason: string | null };
    reopenIssue?: { id: string; status: { id: string }; cancellationReason: string | null };
    issue?: { id: string; status: { id: string }; cancellationReason: string | null };
    status?: { issues: { next: string | null } };
  } | null;
  errors?: { message: string; extensions: { code: string } }[];
}
const FIELDS = 'id status { id } cancellationReason';
const send = async (query: string, variables = {}, as = headers) =>
  (await (await ask(query, as, variables)).json()) as Answer;
const sendChange = (changes: object, id = 'SIS-1', as = headers) => {
  const types: Record<string, string> = { status: 'ID', priority: 'Priority' };
  const names = Object.keys(changes);
  const declared = names.map((name) => `, $${name}: ${types[name] ?? 'String'}`).join('');
  const passed = names.map((name) => `, ${name}: $${name}`).join('');
  const query = `mutation ($id: ID!${declared}) { changeIssue(id: $id${passed}) { ${FIELDS} } }`;
  return send(query, { id, ...changes }, as);
};
const sendReopen = (id = 'sis-1', as = headers) =>
  send(`mutation ($id: ID!) { reopenIssue(id: $id) { ${FIELDS} } }`, { id }, as);
const sendRead = (id = 'SIS-1') => send(`query ($id: ID!) { issue(id: $id) { ${FIELDS} } }`, { id });
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const readOrder = async (statusId: string) =>
  (
    await database
      .select({ number: issues.number })
      .from(issues)
      .where(eq(issues.statusId, statusId))
      .orderBy(asc(issues.position))
  ).map(({ number }) => number);
const readRow = async (number = 1) =>
  (await database.select().from(issues).where(eq(issues.number, number)))[0];

describe('cancellation reason', () => {
  test('can be added, changed, preserved across canceled statuses and reopening, and removed', async () => {
    await create('doing');
    // Canceling never asks for a reason.
    expect((await sendChange({ status: 'canceled' })).data?.changeIssue).toEqual({
      id: 'SIS-1',
      status: { id: 'canceled' },
      cancellationReason: null,
    });

    // Add a multi-line reason with plain text (trimmed, line breaks kept).
    const added = await sendChange({ cancellationReason: '  <b>Duplicate</b> of SIS-2\nSee notes  ' });
    const reason = '<b>Duplicate</b> of SIS-2\nSee notes';
    expect(added.data?.changeIssue?.cancellationReason).toBe(reason);

    // Moving to another canceled status keeps the reason.
    await moveIssue(database, ada, 'SIS-1', { status: 'duplicate' });
    expect((await sendRead()).data?.issue?.cancellationReason).toBe(reason);

    // Reopening keeps the reason in GraphQL and when canceled again.
    expect((await sendReopen()).data?.reopenIssue).toEqual({
      id: 'SIS-1',
      status: { id: 'doing' },
      cancellationReason: reason,
    });
    expect((await sendRead()).data?.issue?.cancellationReason).toBe(reason);
    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    expect((await sendRead()).data?.issue?.cancellationReason).toBe(reason);

    // Last change wins, and empty, whitespace or null removes it.
    expect((await sendChange({ cancellationReason: 'Won’t fix' })).data?.changeIssue?.cancellationReason).toBe(
      'Won’t fix',
    );
    expect((await sendChange({ cancellationReason: ' \n ' })).data?.changeIssue?.cancellationReason).toBeNull();
    await sendChange({ cancellationReason: 'Again' });
    expect((await sendChange({ cancellationReason: null })).data?.changeIssue?.cancellationReason).toBeNull();
  });

  test('can be set in the same call that cancels the issue', async () => {
    await create('todo');
    const { data } = await sendChange({ status: 'canceled', cancellationReason: 'Out of scope' });
    expect(data?.changeIssue).toEqual({
      id: 'SIS-1',
      status: { id: 'canceled' },
      cancellationReason: 'Out of scope',
    });
  });

  test.each(['todo', 'doing', 'done'])(
    'is refused on an issue in %s, even when empty or null',
    async (status) => {
      await create(status);
      for (const cancellationReason of ['Not needed', '', null]) {
        const before = await readRow();
        expect(codeOf(await sendChange({ title: 'Rest', cancellationReason }))).toBe('ISSUE_NOT_CANCELED');
        expect(await readRow()).toEqual(before);
      }
    },
  );

  test('is refused when moving out of canceled in the same call, or when invalid', async () => {
    await create('canceled');
    expect(codeOf(await sendChange({ status: 'todo', cancellationReason: 'Nope' }))).toBe('ISSUE_NOT_CANCELED');
    expect(codeOf(await sendChange({ cancellationReason: 'a'.repeat(501) }))).toBe('INVALID_INPUT');
    const invalid = await sendChange({ cancellationReason: 'bad\0' });
    expect(codeOf(invalid)).toBe('INVALID_INPUT');
    expect(invalid.errors?.[0]?.message).toContain(
      'Control characters are not allowed, except for tabs and line breaks.',
    );
  });

  test('is refused in an archived project, while still readable', async () => {
    await create('canceled');
    await sendChange({ cancellationReason: 'Already done elsewhere' });
    await database.update(projects).set({ archivedAt: new Date() });
    expect(codeOf(await sendChange({ cancellationReason: 'Changed' }))).toBe('PROJECT_ARCHIVED');
    expect((await sendRead()).data?.issue?.cancellationReason).toBe('Already done elsewhere');
  });
});

describe('reopening an issue', () => {
  test('puts it at the top of its last open status, also after done and another canceled status', async () => {
    await create('doing', 'First');
    await create('doing', 'Second');
    // First went: doing -> done -> canceled -> duplicate.
    await moveIssue(database, ada, 'SIS-1', { status: 'done' });
    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    await moveIssue(database, ada, 'SIS-1', { status: 'duplicate' });
    expect(await countOpenIssues(database, ada, ['SIS'])).toEqual([1]);
    await database.update(issues).set({ updatedAt: LONG_AGO }).where(eq(issues.number, 1));

    const { data } = await sendReopen('sis-1');
    expect(data?.reopenIssue).toEqual({
      id: 'SIS-1',
      status: { id: 'doing' },
      cancellationReason: null,
    });
    expect(await readOrder('doing')).toEqual([1, 2]);
    expect(await countOpenIssues(database, ada, ['SIS'])).toEqual([2]);
    expect((await readRow(1))?.updatedAt.getTime()).toBeGreaterThan(LONG_AGO.getTime());
  });

  test('tracks the last open status across moves into open statuses', async () => {
    await create('backlog');
    await moveIssue(database, ada, 'SIS-1', { status: 'todo' });
    await moveIssue(database, ada, 'SIS-1', { status: 'canceled' });
    expect((await sendReopen()).data?.reopenIssue?.status.id).toBe('todo');
  });

  test('reopens into the open status set by changeIssue', async () => {
    await create('backlog');
    expect((await sendChange({ status: 'doing' })).data?.changeIssue?.status.id).toBe('doing');
    expect((await sendChange({ status: 'canceled' })).data?.changeIssue?.status.id).toBe('canceled');
    expect((await sendReopen()).data?.reopenIssue?.status.id).toBe('doing');
  });

  test('goes to Backlog when the last open status was deleted, and deleting that status succeeds', async () => {
    await create('doing');
    await create('backlog', 'Existing');
    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });

    // Deleting the remembered status never fails, and clears lastOpenStatusId.
    await database.delete(statuses).where(eq(statuses.id, 'doing'));
    expect((await readRow(1))?.lastOpenStatusId).toBeNull();

    expect((await sendReopen()).data?.reopenIssue?.status.id).toBe('backlog');
    expect(await readOrder('backlog')).toEqual([1, 2]);
    expect((await readRow(1))?.lastOpenStatusId).toBe('backlog');
  });

  test('goes to Backlog when created as canceled or done, or canceled before tracking', async () => {
    await create('canceled');
    await create('done');
    await changeIssue(database, ada, 'SIS-2', { status: 'canceled' });
    await create('todo');
    await changeIssue(database, ada, 'SIS-3', { status: 'canceled' });
    await database.update(issues).set({ lastOpenStatusId: null }).where(eq(issues.number, 3));

    for (const id of ['SIS-1', 'SIS-2', 'SIS-3']) {
      expect((await sendReopen(id)).data?.reopenIssue?.status.id).toBe('backlog');
    }
    expect(await readOrder('backlog')).toEqual([3, 2, 1]);
  });

  test('does not move an issue twice when two people reopen it at once', async () => {
    await create('doing');
    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    const answers = await Promise.all([sendReopen('SIS-1'), sendReopen('SIS-1')]);
    expect(answers.map(codeOf).toSorted()).toEqual(['ISSUE_NOT_CANCELED', undefined]);
    expect(await readOrder('doing')).toEqual([1]);
  });

  test('notices if someone reopens or deletes the issue while waiting for the lock', async () => {
    await create('canceled');
    const lock = "select from project where id = 'SIS' for update";
    const moved = "update issue set status_id = 'backlog' where number = 1";
    expect(codeOf(await changeWhileWaiting(lock, () => sendReopen(), moved))).toBe('ISSUE_NOT_CANCELED');
    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    const removed = 'delete from issue where number = 1';
    expect(codeOf(await changeWhileWaiting(lock, () => sendReopen(), removed))).toBe('NOT_FOUND');
  });

  test('bumps the order version of both statuses', async () => {
    const now = new Date();
    const pageAndOne = PART_SIZE + 1;
    await database.insert(issues).values(
      ['backlog', 'canceled'].flatMap((statusId, statusIndex) =>
        Array.from({ length: pageAndOne }, (_, index) => {
          const number = statusIndex * pageAndOne + index + 1;
          return {
            id: `issue-${number.toString()}`,
            projectId: 'SIS',
            statusId,
            lastOpenStatusId: statusId === 'backlog' ? 'backlog' : null,
            number,
            title: 'Push',
            description: '',
            priority: 'none' as const,
            createdBy: ada.id,
            position: index * 2 ** 20,
            createdAt: now,
            updatedAt: now,
            descriptionChangedAt: now,
          };
        }),
      ),
    );
    const load = (id: string, after?: string | null) =>
      send('query ($id: ID!, $after: String) { status(id: $id) { issues(after: $after) { next } } }', {
        id,
        after,
      });
    const backlogNext = (await load('backlog')).data?.status?.issues.next;
    const canceledNext = (await load('canceled')).data?.status?.issues.next;
    expect(backlogNext).toBeTruthy();
    expect(canceledNext).toBeTruthy();
    expect((await sendReopen(`SIS-${(pageAndOne + 1).toString()}`)).data?.reopenIssue?.status.id).toBe(
      'backlog',
    );
    expect(codeOf(await load('backlog', backlogNext))).toBe('ORDER_CHANGED');
    expect(codeOf(await load('canceled', canceledNext))).toBe('ORDER_CHANGED');
  });

  test('is for every member, and refused when not canceled, archived, signed out, or unknown', async () => {
    await create('doing');
    expect(codeOf(await sendReopen())).toBe('ISSUE_NOT_CANCELED');

    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    await database.update(accounts).set({ role: 'member' }).where(eq(accounts.id, ada.id));
    expect(codeOf(await sendChange({ cancellationReason: 'Member reason' }))).toBeUndefined();
    expect(codeOf(await sendReopen())).toBeUndefined();

    await changeIssue(database, ada, 'SIS-1', { status: 'canceled' });
    expect(codeOf(await sendReopen('SIS-9'))).toBe('NOT_FOUND');
    expect(codeOf(await sendReopen('SIS-1', {}))).toBe('NOT_SIGNED_IN');
    await expect(reopenIssue(database, undefined, 'SIS-1')).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });

    await database.update(projects).set({ archivedAt: new Date() });
    expect(codeOf(await sendReopen())).toBe('PROJECT_ARCHIVED');
  });
});
