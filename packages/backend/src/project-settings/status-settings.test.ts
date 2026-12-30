import { eq, ne } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { createIssue } from '../issues/create-issue.ts';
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
  }
  expect(await names()).toEqual(FIRST);
});
