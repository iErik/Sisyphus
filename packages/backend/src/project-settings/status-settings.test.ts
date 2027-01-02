import { asc, eq, ne } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { changeIssue } from '../issues/change-issue.ts';
import { createIssue } from '../issues/create-issue.ts';
import { issues } from '../issues/issues-tables.ts';
import { reopenIssue } from '../issues/reopen-issue.ts';
import { createProject } from '../projects/create-project.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const FIRST = ['Backlog', 'To do', 'In progress', 'In review', 'Done', 'Canceled'];
let headers: Record<string, string>;
let ada: Account;
let projectId: string;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const [found] = await database.select().from(accounts);
  if (!found) throw new Error('Setup made no account');
  ada = found;
  projectId = (await create('Sisyphus', 'SIS')).id;
  await create('Zeus', 'ZEUS');
});

const create = (name: string, prefix: string) => createProject(database, ada, { name, prefix, color: 'blue' });

interface Answer {
  data?: { status: Record<string, unknown>; project: { statuses: { id: string; name: string }[] } };
  errors?: { message: string; extensions: { code: string } }[];
}
const send = async (query: string, variables: object, as = headers) =>
  (await (await ask(query, as, variables)).json()) as Answer;
const add = (details: object, as = headers) =>
  send(
    `mutation ($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {
      status: addStatus(projectId: $projectId, category: $category, name: $name, color: $color) {
        id name category color isBacklog
      }
    }`,
    { projectId, category: 'ACTIVE', name: 'Blocked', ...details },
    as,
  );
const change = (id: string, changes: object, as = headers) =>
  send(
    `mutation ($id: ID!, $name: String, $color: StatusColor) {
      status: changeStatus(id: $id, name: $name, color: $color) { id name category color isBacklog }
    }`,
    { id, ...changes },
    as,
  );
const move = (id: string, below?: string | null, as = headers) =>
  send(
    `mutation ($id: ID!, $below: ID) {
      status: moveStatus(id: $id, below: $below) { id name category color isBacklog }
    }`,
    { id, below },
    as,
  );
const remove = (id: string, choices: object = {}, as = headers) =>
  send(
    `mutation ($id: ID!, $moveTo: ID, $expectedIssues: Int) {
      status: deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {
        id name category color isBacklog
      }
    }`,
    { id, ...choices },
    as,
  );
const problemOf = ({ errors }: Answer) => errors?.map(({ message, extensions }) => [extensions.code, message])[0];
const codeOf = (answer: Answer) => problemOf(answer)?.[0];

/** The statuses of Sisyphus, in the order that the API gives them. */
async function list() {
  const query = '{ project(prefix: "SIS") { statuses { id name color isBacklog } } }';
  return (await send(query, {})).data?.project.statuses ?? [];
}
const names = async () => (await list()).map(({ name }) => name);
async function idOf(name: string) {
  const id = (await list()).find((status) => status.name === name)?.id;
  if (!id) throw new Error(`There is no status ${name}`);
  return id;
}
const archive = () => database.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, projectId));
const makeMember = () => database.update(accounts).set({ role: 'member' });
const issuesIn = (statusId: string) =>
  database.select().from(issues).where(eq(issues.statusId, statusId)).orderBy(asc(issues.position), asc(issues.id));
async function issueRow(id: string) {
  const [found] = await database.select().from(issues).where(eq(issues.id, id));
  if (!found) throw new Error(`There is no issue ${id}`);
  return found;
}
async function statusRow(id: string) {
  const [found] = await database.select().from(statuses).where(eq(statuses.id, id));
  if (!found) throw new Error(`There is no status ${id}`);
  return found;
}
const issueId = (issue: { prefix: string; number: number }) => `${issue.prefix}-${issue.number.toString()}`;

describe('adding a status', () => {
  test.each([
    ['NOT_STARTED', 'GRAY', 2],
    ['ACTIVE', 'YELLOW', 4],
    ['DONE', 'GREEN', 5],
    ['CANCELED', 'RED', 6],
  ])('puts it last in %s, in %s', async (category, color, place) => {
    const { data } = await add({ category, name: ' New ' });
    expect(data?.status).toMatchObject({ name: 'New', category, color, isBacklog: false });
    expect(await names()).toEqual(FIRST.toSpliced(place, 0, 'New'));
    // The other project keeps its positions, from 0 to 5.
    const others = await database.select().from(statuses).where(ne(statuses.projectId, projectId));
    expect(others.map((status) => status.position).toSorted()).toEqual([...FIRST.keys()]);
  });

  test('takes another color, and also fills a category without statuses', async () => {
    await database.delete(statuses).where(eq(statuses.id, await idOf('Done')));
    const { data } = await add({ category: 'DONE', name: 'Shipped', color: 'PINK' });
    expect(data?.status).toMatchObject({ category: 'DONE', color: 'PINK' });
    expect(await names()).toEqual(FIRST.with(4, 'Shipped'));
  });

  test('refuses more than 30, and the board can still load them all', async () => {
    for (let count = 7; count < 30; count += 1) await add({ name: `Step ${count.toString()}` });
    // Both would fit alone.
    const codes = (await Promise.all([add({ name: 'One' }), add({ name: 'Other' })])).map(codeOf);
    expect(codes.toSorted()).toEqual(['TOO_MANY_STATUSES', undefined]);
    const board = `{ project(prefix: "SIS") { id statuses {
      id name category color issueCount
      issues { next issues { id title priority assignee { name email } } }
    } } }`;
    const { data, errors } = await send(board, {});
    expect(errors).toBeUndefined();
    expect(data?.project.statuses).toHaveLength(30);
  });

  test('needs an existing project that isn’t archived', async () => {
    for (const unknown of ['SIS', 'a\0']) expect(codeOf(await add({ projectId: unknown }))).toBe('NOT_FOUND');
    await archive();
    expect(codeOf(await add({}))).toBe('PROJECT_ARCHIVED');
    expect(await names()).toEqual(FIRST);
  });
});

describe('changing a status', () => {
  test('changes the name, the color or both, and nothing else', async () => {
    const id = await idOf('In review');
    const before = await list();
    const same = { id, category: 'ACTIVE', isBacklog: false };
    expect((await change(id, { name: ' Checking ' })).data?.status).toEqual({ ...same, name: 'Checking', color: 'PURPLE' });
    expect((await change(id, { color: 'PINK' })).data?.status).toEqual({ ...same, name: 'Checking', color: 'PINK' });
    const { data } = await change(id, { name: 'CHECKING', color: 'BLUE' });
    expect(data?.status).toEqual({ ...same, name: 'CHECKING', color: 'BLUE' });
    const after = before.map((status) => (status.id === id ? { ...status, name: 'CHECKING', color: 'BLUE' } : status));
    expect(await list()).toEqual(after);
    for (const nothing of [{}, { name: null, color: null }]) expect((await change(id, nothing)).data?.status).toEqual(data?.status);
    expect(await list()).toEqual(after);
  });

  test('new issues still start in Backlog after it gets another name, and comes later', async () => {
    const id = await idOf('Backlog');
    expect((await change(id, { name: 'Ideas', color: 'PINK' })).data?.status).toMatchObject({ isBacklog: true });
    await database.update(statuses).set({ position: 9 }).where(eq(statuses.id, id));
    expect((await createIssue(database, ada, { project: 'SIS', title: 'Push' })).statusId).toBe(id);
  });

  test('needs an existing status, of a project that isn’t archived', async () => {
    const id = await idOf('Done');
    for (const unknown of ['Done', 'a\0']) expect(codeOf(await change(unknown, { name: 'New' }))).toBe('NOT_FOUND');
    await archive();
    expect(codeOf(await change(id, { name: 'New' }))).toBe('PROJECT_ARCHIVED');
    expect(await names()).toEqual(FIRST);
  });

  test('keeps what someone else changes at the same moment', async () => {
    const id = await idOf('Done');
    const lock = `select from project where id = '${projectId}' for update`;
    const rename = `update status set name = 'Shipped' where id = '${id}'`;
    const { data } = await changeWhileWaiting(lock, () => change(id, { color: 'PINK' }), rename);
    expect(data?.status).toMatchObject({ name: 'Shipped', color: 'PINK' });
    expect(await names()).toEqual(FIRST.with(4, 'Shipped'));
  });
});

test.each(['', ' \t', 'a\nb', 'a'.repeat(41)])('refuses the name %j', async (name) => {
  const problem = ['INVALID_INPUT', 'The name must have 1 to 40 characters, on one line.'];
  expect(problemOf(await add({ name }))).toEqual(problem);
  expect(problemOf(await change(await idOf('Done'), { name, color: 'PINK' }))).toEqual(problem);
  expect(await names()).toEqual(FIRST);
});

test('refuses a name that another status of the project has, in capitals or not', async () => {
  const problem = ['STATUS_NAME_IN_USE', 'This project already has a status named “In review”.'];
  expect(problemOf(await add({ name: ' IN review' }))).toEqual(problem);
  expect(problemOf(await change(await idOf('Done'), { name: 'in review' }))).toEqual(problem);
  expect(await names()).toEqual(FIRST);
});

test('gives a name only once when two people want it at the same moment', async () => {
  const id = await idOf('Done');
  const codes = (await Promise.all([add({ name: 'New' }), add({ name: 'new' }), change(id, { name: 'NEW' })])).map(codeOf);
  expect(codes.filter((code) => code === 'STATUS_NAME_IN_USE')).toHaveLength(2);
  expect(codes).toContain(undefined);
});

test('refuses members and people who are signed out', async () => {
  const id = await idOf('Done');
  await makeMember();
  for (const [as, code] of [[headers, 'NOT_ALLOWED'], [{}, 'NOT_SIGNED_IN']] as const) {
    expect(codeOf(await add({}, as))).toBe(code);
    expect(codeOf(await change(id, { name: 'New' }, as))).toBe(code);
    expect(codeOf(await remove(id, {}, as))).toBe(code);
    expect(codeOf(await move(id, undefined, as))).toBe(code);
  }
  expect(await names()).toEqual(FIRST);
});

describe('moving a status', () => {
  test('moves within its category and leaves other categories alone', async () => {
    const progress = await idOf('In progress');
    const review = await idOf('In review');
    const todo = await idOf('To do');
    await add({ category: 'NOT_STARTED', name: 'Waiting' });
    const waiting = await idOf('Waiting');
    expect(await names()).toEqual(['Backlog', 'To do', 'Waiting', 'In progress', 'In review', 'Done', 'Canceled']);
    expect((await move(review)).data?.status).toMatchObject({ id: review, name: 'In review', category: 'ACTIVE', isBacklog: false });
    expect(await names()).toEqual(['Backlog', 'To do', 'Waiting', 'In review', 'In progress', 'Done', 'Canceled']);
    expect((await move(progress, review)).data?.status).toMatchObject({ id: progress });
    expect(await names()).toEqual(['Backlog', 'To do', 'Waiting', 'In review', 'In progress', 'Done', 'Canceled']);
    expect((await move(waiting)).data?.status).toMatchObject({ id: waiting });
    expect(await names()).toEqual(['Backlog', 'Waiting', 'To do', 'In review', 'In progress', 'Done', 'Canceled']);
    expect((await move(waiting, todo)).data?.status).toMatchObject({ id: waiting });
    expect(await names()).toEqual(['Backlog', 'To do', 'Waiting', 'In review', 'In progress', 'Done', 'Canceled']);
    expect((await move(waiting, await idOf('Backlog'))).data?.status).toMatchObject({ id: waiting });
    expect(await names()).toEqual(['Backlog', 'Waiting', 'To do', 'In review', 'In progress', 'Done', 'Canceled']);
  });

  test('leaves a status alone in its category where it is', async () => {
    const done = await idOf('Done');
    const canceled = await idOf('Canceled');
    expect((await move(done)).errors).toBeUndefined();
    expect((await move(canceled)).errors).toBeUndefined();
    expect(await names()).toEqual(FIRST);
    expect((await add({ category: 'DONE', name: 'Shipped' })).errors).toBeUndefined();
    expect(await names()).toEqual(['Backlog', 'To do', 'In progress', 'In review', 'Done', 'Shipped', 'Canceled']);
  });

  test('keeps Backlog first and refuses moving it or landing before it', async () => {
    const backlog = await idOf('Backlog');
    expect(problemOf(await move(backlog))).toEqual([
      'BACKLOG_IMMOVABLE',
      "Backlog always stays first, so it can't be moved.",
    ]);
    expect(problemOf(await move(backlog, await idOf('To do')))).toEqual([
      'BACKLOG_IMMOVABLE',
      "Backlog always stays first, so it can't be moved.",
    ]);
    expect(problemOf(await move(await idOf('To do'), backlog))).toBeUndefined();
    expect(await names()).toEqual(FIRST);
    // Moving to the top of Not started always lands after Backlog.
    const other = await add({ category: 'NOT_STARTED', name: 'Waiting' });
    expect(other.errors).toBeUndefined();
    const waiting = await idOf('Waiting');
    expect((await move(waiting)).errors).toBeUndefined();
    expect(await names()).toEqual(['Backlog', 'Waiting', 'To do', 'In progress', 'In review', 'Done', 'Canceled']);
    expect((await move(waiting, backlog)).errors).toBeUndefined();
    expect(await names()).toEqual(['Backlog', 'Waiting', 'To do', 'In progress', 'In review', 'Done', 'Canceled']);
  });

  test('refuses bad places, missing statuses and archived projects', async () => {
    const review = await idOf('In review');
    const progress = await idOf('In progress');
    const todo = await idOf('To do');
    expect(codeOf(await move(review, review))).toBe('INVALID_INPUT');
    expect(codeOf(await move(review, todo))).toBe('INVALID_INPUT');
    expect(codeOf(await move(review, 'missing'))).toBe('PLACE_GONE');
    const [otherProjectStatus] = await database.select().from(statuses).where(ne(statuses.projectId, projectId)).limit(1);
    if (!otherProjectStatus) throw new Error('The other project has no status');
    expect(codeOf(await move(review, otherProjectStatus.id))).toBe('PLACE_GONE');
    for (const unknown of ['In review', 'a\0']) expect(codeOf(await move(unknown))).toBe('NOT_FOUND');
    expect(await names()).toEqual(FIRST);
    // A move to the same place is a no-op, and doesn't change the rows.
    const before = await statusRow(progress);
    expect((await move(progress)).data?.status).toMatchObject({ id: progress });
    expect(await statusRow(progress)).toEqual(before);
    await archive();
    expect(codeOf(await move(review))).toBe('PROJECT_ARCHIVED');
    expect(await names()).toEqual(FIRST);
  });

  test('does not change issues in a moved status', async () => {
    const review = await idOf('In review');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Still here', status: review });
    const beforeIssue = await issueRow(issue.id);
    const beforeStatus = await statusRow(review);
    await move(review);
    expect(await issueRow(issue.id)).toEqual(beforeIssue);
    const afterStatus = await statusRow(review);
    expect(afterStatus.orderVersion).toBe(beforeStatus.orderVersion);
    expect(afterStatus.position).not.toBe(beforeStatus.position);
  });

  test('sees a concurrent deletion of the moved or below status', async () => {
    const lock = `select from project where id = '${projectId}' for update`;
    const review = await idOf('In review');
    const progress = await idOf('In progress');
    expect(
      codeOf(
        await changeWhileWaiting(lock, () => move(review), `delete from status where id = '${review}'`),
      ),
    ).toBe('NOT_FOUND');
    expect(
      codeOf(
        await changeWhileWaiting(lock, () => move(progress, review), `delete from status where id = '${review}'`),
      ),
    ).toBe('PLACE_GONE');
  });
});

describe('deleting a status', () => {
  test('deletes a status without issues, also the last one of its category', async () => {
    const id = await idOf('Canceled');
    const { data } = await remove(id);
    expect(data?.status).toMatchObject({ id, name: 'Canceled', category: 'CANCELED', color: 'RED', isBacklog: false });
    expect(await names()).toEqual(FIRST.filter((name) => name !== 'Canceled'));
  });

  test('refuses Backlog', async () => {
    const id = await idOf('Backlog');
    expect(problemOf(await remove(id))).toEqual([
      'BACKLOG_UNDELETABLE',
      "Backlog can't be deleted. You can rename it or change its color instead.",
    ]);
    expect(await names()).toEqual(FIRST);
  });

  test('refuses a status with issues, unless told to delete them', async () => {
    const source = await idOf('In review');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Arrived', status: source });
    for (const choices of [{}, { expectedIssues: 0 }]) {
      expect(problemOf(await remove(source, choices))).toEqual([
        'STATUS_ISSUES_CHANGED',
        'This status now has 1 issue. Nothing was deleted.',
      ]);
      expect(await names()).toContain('In review');
      expect((await issuesIn(source)).map(({ id }) => id)).toEqual([issue.id]);
    }
    expect((await remove(source, { expectedIssues: 1 })).errors).toBeUndefined();
    expect(await names()).not.toContain('In review');
    expect(await issuesIn(source)).toEqual([]);
  });

  test('refuses choices that do not fit, and changes nothing', async () => {
    const source = await idOf('In review');
    const target = await idOf('To do');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Stay', status: source });
    const [otherProjectStatus] = await database.select().from(statuses).where(ne(statuses.projectId, projectId)).limit(1);
    if (!otherProjectStatus) throw new Error('The other project has no status');
    const cases: [object, string][] = [
      [{ moveTo: source }, 'INVALID_INPUT'],
      [{ moveTo: 'nothing' }, 'STATUS_UNKNOWN'],
      [{ moveTo: otherProjectStatus.id }, 'STATUS_UNKNOWN'],
      [{ moveTo: target, expectedIssues: 1 }, 'INVALID_INPUT'],
      [{ expectedIssues: -1 }, 'INVALID_INPUT'],
    ];
    for (const [choices, code] of cases) expect(codeOf(await remove(source, choices))).toBe(code);
    expect(await names()).toEqual(FIRST);
    expect((await issuesIn(source)).map(({ id }) => id)).toEqual([issue.id]);
  });

  test('needs an existing status of a project that is not archived', async () => {
    const id = await idOf('Done');
    for (const unknown of ['Done', 'a\0']) expect(codeOf(await remove(unknown))).toBe('NOT_FOUND');
    await archive();
    expect(codeOf(await remove(id))).toBe('PROJECT_ARCHIVED');
    expect(await names()).toEqual(FIRST);
  });

  test('moves its issues below another status’s, in their order, without changing when they changed', async () => {
    const source = await idOf('In review');
    const target = await idOf('To do');
    await createIssue(database, ada, { project: 'SIS', title: 'Already there', status: target });
    const first = await createIssue(database, ada, { project: 'SIS', title: 'First', status: source });
    const second = await createIssue(database, ada, { project: 'SIS', title: 'Second', status: source });
    const sourceBefore = await issuesIn(source);
    const targetBefore = await issuesIn(target);
    const changedAt = new Map(sourceBefore.map((issue) => [issue.id, issue.updatedAt.getTime()]));
    const orderBefore = (await statusRow(target)).orderVersion;
    const { data } = await remove(source, { moveTo: target });
    expect(data?.status).toMatchObject({ id: source, name: 'In review', category: 'ACTIVE', isBacklog: false });
    expect(await names()).toEqual(FIRST.filter((name) => name !== 'In review'));
    const targetAfter = await issuesIn(target);
    expect(targetAfter.map(({ title }) => title)).toEqual(['Already there', 'Second', 'First']);
    expect(targetAfter.slice(targetBefore.length).map(({ id }) => id)).toEqual([second.id, first.id]);
    expect(Math.min(...targetAfter.slice(targetBefore.length).map(({ position }) => position))).toBeGreaterThan(
      Math.max(...targetBefore.map(({ position }) => position)),
    );
    for (const moved of targetAfter.slice(targetBefore.length)) {
      expect(moved.updatedAt.getTime()).toBe(changedAt.get(moved.id));
      expect(moved.lastOpenStatusId).toBe(target);
    }
    expect((await statusRow(target)).orderVersion).toBe(orderBefore + 1);
  });

  test('moves into a closed status, so reopening falls back to Backlog', async () => {
    const source = await idOf('In progress');
    const target = await idOf('Done');
    const canceled = await idOf('Canceled');
    const backlog = await idOf('Backlog');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Closed road', status: source });
    await remove(source, { moveTo: target });
    expect((await issueRow(issue.id)).lastOpenStatusId).toBeNull();
    await changeIssue(database, ada, issueId(issue), { status: canceled });
    expect((await reopenIssue(database, ada, issueId(issue))).statusId).toBe(backlog);
  });

  test('moves into an open status, so reopening returns there', async () => {
    const source = await idOf('In review');
    const target = await idOf('To do');
    const canceled = await idOf('Canceled');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Open road', status: source });
    await remove(source, { moveTo: target });
    expect((await issueRow(issue.id)).lastOpenStatusId).toBe(target);
    await changeIssue(database, ada, issueId(issue), { status: canceled });
    expect((await reopenIssue(database, ada, issueId(issue))).statusId).toBe(target);
  });

  test('deletes its issues too, exactly as many as expected, and never reuses their numbers', async () => {
    const source = await idOf('In review');
    const other = await createIssue(database, ada, { project: 'SIS', title: 'Kept' });
    const one = await createIssue(database, ada, { project: 'SIS', title: 'One', status: source });
    const two = await createIssue(database, ada, { project: 'SIS', title: 'Two', status: source });
    for (const wrong of [{}, { expectedIssues: 1 }, { expectedIssues: 3 }]) {
      expect(problemOf(await remove(source, wrong))).toEqual([
        'STATUS_ISSUES_CHANGED',
        'This status now has 2 issues. Nothing was deleted.',
      ]);
      expect(await issuesIn(source)).toHaveLength(2);
    }
    const { data } = await remove(source, { expectedIssues: 2 });
    expect(data?.status).toMatchObject({ id: source, name: 'In review' });
    expect(await names()).not.toContain('In review');
    for (const id of [one.id, two.id]) {
      expect(await database.select().from(issues).where(eq(issues.id, id))).toEqual([]);
    }
    expect((await issueRow(other.id)).title).toBe('Kept');
    const next = await createIssue(database, ada, { project: 'SIS', title: 'Next' });
    expect(next.number).toBe(Math.max(other.number, one.number, two.number) + 1);
  });

  test('deletes an empty status when told to delete zero issues', async () => {
    expect((await add({ name: 'Empty' })).errors).toBeUndefined();
    const id = await idOf('Empty');
    expect((await remove(id, { expectedIssues: 0 })).errors).toBeUndefined();
    expect(await names()).not.toContain('Empty');
  });

  test('deletes a status only once when two people ask at the same moment', async () => {
    const id = await idOf('Done');
    const codes = (await Promise.all([remove(id), remove(id)])).map(codeOf);
    expect(codes.toSorted()).toEqual(['NOT_FOUND', undefined]);
    expect(await names()).not.toContain('Done');
  });

  test('sees an issue moving into it while waiting, and refuses instead of deleting it unseen', async () => {
    const source = await idOf('In review');
    const target = await idOf('To do');
    const moved = await createIssue(database, ada, { project: 'SIS', title: 'Arrives' });
    const lock = `select from project where id = '${projectId}' for update`;
    const arrive = `update "issue" set status_id = '${source}' where id = '${moved.id}'`;
    const answer = await changeWhileWaiting(lock, () => remove(source, { expectedIssues: 0 }), arrive);
    expect(problemOf(answer)).toEqual([
      'STATUS_ISSUES_CHANGED',
      'This status now has 1 issue. Nothing was deleted.',
    ]);
    expect(await names()).toContain('In review');
    expect((await issueRow(moved.id)).statusId).toBe(source);
    await remove(source, { moveTo: target });
    expect((await issueRow(moved.id)).statusId).toBe(target);
  });

  test('never changes an issue into a status whose deletion got the lock first', async () => {
    const source = await idOf('Done');
    const issue = await createIssue(database, ada, { project: 'SIS', title: 'Wanderer' });
    const lock = `select from project where id = '${projectId}' for update`;
    const gone = `delete from status where id = '${source}'`;
    await expect(
      changeWhileWaiting(lock, () => changeIssue(database, ada, issueId(issue), { status: source }), gone),
    ).rejects.toMatchObject({ code: 'STATUS_UNKNOWN' });
    expect((await issueRow(issue.id)).statusId).not.toBe(source);
    expect(await database.select().from(statuses).where(eq(statuses.id, source))).toEqual([]);
  });

  test('never creates an issue in a status whose deletion got the lock first', async () => {
    const source = await idOf('Done');
    const lock = `select from project where id = '${projectId}' for update`;
    const gone = `delete from status where id = '${source}'`;
    await expect(
      changeWhileWaiting(lock, () => createIssue(database, ada, { project: 'SIS', title: 'Late', status: source }), gone),
    ).rejects.toMatchObject({ code: 'STATUS_UNKNOWN' });
    expect(await database.select().from(issues).where(eq(issues.title, 'Late'))).toEqual([]);
  });
});
