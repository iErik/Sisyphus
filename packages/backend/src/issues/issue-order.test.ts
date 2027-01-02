import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { findAnyStatus } from '../projects/projects.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { changeIssue } from './change-issue.ts';
import { createIssue } from './create-issue.ts';
import { deleteIssue } from './delete-issue.ts';
import { issues } from './issues-tables.ts';
import { countIssues, listIssues, MAX_PART_SIZE, PART_SIZE } from './list-issues.ts';
import { moveIssue } from './move-issue.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const LONG_AGO = new Date('2026-01-01');
let headers: Record<string, string>;
let ada: Account;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const [found] = await database.select().from(accounts);
  if (!found) throw new Error('Setup made no account');
  ada = found;
  for (const id of ['SIS', 'ZEUS']) {
    await database.insert(projects).values({ id, name: id, color: 'blue', prefix: id, createdAt: LONG_AGO });
    const rows = (['todo', 'doing', 'done'] as const).map((name, position) => {
      const statusId = `${id} ${name}`;
      return { id: statusId, projectId: id, name, category: 'active', color: 'gray', position, isBacklog: position === 0 } as const;
    });
    await database.insert(statuses).values(rows);
  }
});

const create = (status = 'SIS todo', project = 'SIS') =>
  createIssue(database, ada, { project, title: 'Push', status });
/** Creates this many, with number 1 at the top. */
async function createInOrder(amount: number) {
  const now = new Date();
  await database.insert(issues).values(
    Array.from({ length: amount }, (_, index) => {
      const texts = { id: index.toString(), title: 'Push', description: '' };
      const dates = { createdAt: now, updatedAt: LONG_AGO, descriptionChangedAt: now };
      const place = { projectId: 'SIS', statusId: 'SIS todo', number: index + 1, position: index * 2 ** 20 };
      return { ...texts, ...dates, ...place, priority: 'none' as const, createdBy: ada.id };
    }),
  );
  await database.update(projects).set({ lastIssueNumber: amount }).where(eq(projects.id, 'SIS'));
}
const readOrder = async (status = 'SIS todo') => {
  const rows = await database
    .select()
    .from(issues)
    .where(eq(issues.statusId, status))
    .orderBy(asc(issues.position));
  return rows.map(({ number }) => number);
};
const readRows = () => database.select().from(issues).orderBy(asc(issues.number));

interface Answer {
  data?: { moveIssue: unknown; status: { issues: Part; issueCount: number }; project: { statuses: Status[] } } | null;
  errors?: { extensions: { code: string } }[];
}
interface Part {
  issues: { id: string }[];
  next: string | null;
}
interface Status {
  issueCount: number;
  issues: Part;
}
const send = async (query: string, variables = {}, as = headers) =>
  (await (await ask(query, as, variables)).json()) as Answer;
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const sendMove = (number: number, status: string, below?: string | null, as = headers) =>
  send(
    `mutation ($id: ID!, $status: ID!, $below: ID) {
      moveIssue(id: $id, status: $status, below: $below) { id status { id } }
    }`,
    { id: `sis-${number.toString()}`, status, below },
    as,
  );

describe('moving an issue', () => {
  test.each([
    [3, undefined, [3, 1, 2, 4]],
    [3, null, [3, 1, 2, 4]],
    [1, 'SIS-2', [2, 1, 3, 4]],
    [1, 'sis-4', [2, 3, 4, 1]],
    [4, 'SIS-1', [1, 4, 2, 3]],
  ])('%i below %s in the same status, without a new date', async (number, below, expected) => {
    await createInOrder(4);
    const { data } = await sendMove(number, 'SIS todo', below);
    expect(data?.moveIssue).toEqual({ id: `SIS-${number.toString()}`, status: { id: 'SIS todo' } });
    expect(await readOrder()).toEqual(expected);
    expect((await readRows()).every(({ updatedAt }) => updatedAt.getTime() === LONG_AGO.getTime())).toBe(true);
  });

  test('to another status, with a new date', async () => {
    await createInOrder(3);
    // An empty one, then above and below what's there.
    expect((await sendMove(2, 'SIS doing')).data?.moveIssue).toMatchObject({ status: { id: 'SIS doing' } });
    await sendMove(1, 'SIS doing');
    await sendMove(3, 'SIS doing', 'SIS-1');
    expect(await readOrder('SIS doing')).toEqual([1, 3, 2]);
    expect(await readOrder()).toEqual([]);
    expect((await readRows()).every(({ updatedAt }) => updatedAt > LONG_AGO)).toBe(true);
  });

  test('to where it already is saves nothing', async () => {
    await createInOrder(3);
    const before = [await readRows(), await database.select().from(statuses)];
    await sendMove(1, 'SIS todo');
    await sendMove(3, 'SIS todo', 'SIS-2');
    expect([await readRows(), await database.select().from(statuses)]).toEqual(before);
  });

  test('works however often issues move to the same place', async () => {
    await createInOrder(4);
    // Each one lands in half the room that the one before had, so it runs out after about 20.
    for (let time = 0; time < 30; time += 1) {
      const [, , third = 0] = await readOrder();
      expect(codeOf(await sendMove(third, 'SIS todo', 'SIS-1'))).toBeUndefined();
      expect((await readOrder()).slice(0, 2)).toEqual([1, third]);
    }
    expect((await readOrder()).toSorted()).toEqual([1, 2, 3, 4]);
    expect((await readOrder()).at(-1)).toBe(4);
  });

  test('leaves a clear order when many move at the same moment', async () => {
    await createInOrder(12);
    const answers = await Promise.all(
      Array.from({ length: 24 }, (_, index) => {
        const status = index % 3 === 0 ? 'SIS doing' : 'SIS todo';
        return sendMove((index % 11) + 2, status, index % 2 === 0 && index % 3 ? 'SIS-1' : null);
      }),
    );
    expect(answers.map(codeOf).filter(Boolean)).toEqual([]);
    const rows = await readRows();
    expect(rows).toHaveLength(12);
    expect(new Set(rows.map(({ statusId, position }) => `${statusId} ${position.toString()}`)).size).toBe(12);
  });

  test.each([
    ['SIS todo', 'SIS-3', 'PLACE_GONE'],
    ['SIS todo', 'SIS-9', 'PLACE_GONE'],
    ['SIS todo', 'ZEUS-1', 'PLACE_GONE'],
    ['SIS todo', 'nothing\0', 'PLACE_GONE'],
    ['SIS todo', 'SIS-1', 'INVALID_INPUT'],
    ['ZEUS todo', null, 'STATUS_UNKNOWN'],
  ])('to %s below %j is refused with %s', async (status, below, code) => {
    await createInOrder(2);
    await create('SIS doing');
    await create('ZEUS todo', 'ZEUS');
    const before = await readRows();
    expect(codeOf(await sendMove(1, status, below))).toBe(code);
    expect(await readRows()).toEqual(before);
  });

  test('is refused if the issue to land under disappears at the same moment', async () => {
    await createInOrder(3);
    const lock = "select from project where id = 'SIS' for update";
    const move = () => sendMove(1, 'SIS todo', 'SIS-3');
    expect(codeOf(await changeWhileWaiting(lock, move, 'delete from issue where number = 3'))).toBe('PLACE_GONE');
    expect(await readOrder()).toEqual([1, 2]);
  });

  test('is refused in an archived project and while signed out, and for an unknown issue', async () => {
    await createInOrder(2);
    expect(codeOf(await sendMove(9, 'SIS todo'))).toBe('NOT_FOUND');
    expect(codeOf(await sendMove(2, 'SIS todo', null, {}))).toBe('NOT_SIGNED_IN');
    const signedOut = moveIssue(database, undefined, 'SIS-2', { status: 'SIS todo' });
    await expect(signedOut).rejects.toMatchObject({ code: 'NOT_SIGNED_IN' });
    await database.update(projects).set({ archivedAt: new Date() });
    expect(codeOf(await sendMove(2, 'SIS todo'))).toBe('PROJECT_ARCHIVED');
  });
});

describe('loading the issues of a status', () => {
  const load = (after?: string | null, id = 'SIS todo', first?: number | null) =>
    send(
      'query ($id: ID!, $after: String, $first: Int) { status(id: $id) { issueCount issues(after: $after, first: $first) { next issues { id } } } }',
      { id, after, first },
    );

  test.each([1, PART_SIZE, PART_SIZE + 1, 2 * PART_SIZE + 5])('gives each of %i once, in order', async (amount) => {
    await createInOrder(amount);
    await database.update(projects).set({ archivedAt: new Date() });
    const ids: string[] = [];
    let after: string | null | undefined;
    let parts = 0;
    do {
      parts += 1;
      const { data } = await load(after);
      expect(data?.status.issueCount).toBe(amount);
      ids.push(...(data?.status.issues.issues ?? []).map(({ id }) => id));
      after = data?.status.issues.next;
    } while (after);
    expect(parts).toBe(Math.ceil(amount / PART_SIZE));
    expect(ids).toEqual(Array.from({ length: amount }, (_, index) => `SIS-${(index + 1).toString()}`));
  });

  test('uses the default when first is left out or null', async () => {
    await createInOrder(PART_SIZE + 1);
    for (const first of [undefined, null]) {
      const part = (await load(undefined, 'SIS todo', first)).data?.status.issues;
      expect(part?.issues).toHaveLength(PART_SIZE);
      expect(part?.issues.at(-1)?.id).toBe(`SIS-${PART_SIZE.toString()}`);
      expect(part?.next).not.toBeNull();
    }
  });

  test('gives as many issues as first asks for, continuing in order', async () => {
    await createInOrder(11);
    const ids: string[] = [];
    let after: string | null | undefined;
    let parts = 0;
    do {
      parts += 1;
      const part = (await load(after, 'SIS todo', 4)).data?.status.issues;
      ids.push(...(part?.issues ?? []).map(({ id }) => id));
      after = part?.next;
    } while (after);
    expect(parts).toBe(3);
    expect(ids).toEqual(Array.from({ length: 11 }, (_, index) => `SIS-${(index + 1).toString()}`));
  });

  test('allows up to the largest part', async () => {
    await createInOrder(MAX_PART_SIZE + 1);
    const first = (await load(undefined, 'SIS todo', MAX_PART_SIZE)).data?.status.issues;
    expect(first?.issues).toHaveLength(MAX_PART_SIZE);
    expect(first?.issues[0]?.id).toBe('SIS-1');
    expect(first?.issues.at(-1)?.id).toBe(`SIS-${MAX_PART_SIZE.toString()}`);
    expect(first?.next).not.toBeNull();
    const rest = (await load(first?.next, 'SIS todo', MAX_PART_SIZE)).data?.status.issues;
    expect(rest?.issues.map(({ id }) => id)).toEqual([`SIS-${(MAX_PART_SIZE + 1).toString()}`]);
    expect(rest?.next).toBeNull();
  });

  test.each([0, -1, MAX_PART_SIZE + 1])('refuses %i issues at a time', async (first) => {
    await createInOrder(1);
    expect(codeOf(await load(undefined, 'SIS todo', first))).toBe('INVALID_INPUT');
  });

  test.each<[string, () => Promise<unknown>]>([
    ['a new issue', () => create()],
    ['a move within the status', () => moveIssue(database, ada, 'SIS-9', { status: 'SIS todo' })],
    ['a move out of it', () => moveIssue(database, ada, 'SIS-9', { status: 'SIS doing' })],
    ['a move into it', () => moveIssue(database, ada, 'SIS-52', { status: 'SIS todo' })],
    ['a new status', () => changeIssue(database, ada, 'SIS-9', { status: 'SIS doing' })],
    ['a new status that leads here', () => changeIssue(database, ada, 'SIS-52', { status: 'SIS todo' })],
    ['a deleted issue', () => deleteIssue(database, ada, 'SIS-9')],
  ])('notices %s between two parts', async (_, change) => {
    await createInOrder(PART_SIZE + 1);
    await create('SIS doing');
    const next = (await load()).data?.status.issues.next;
    await change();
    expect(codeOf(await load(next))).toBe('ORDER_CHANGED');
  });

  test('goes on after changes that leave the order alone', async () => {
    await createInOrder(PART_SIZE + 1);
    const next = (await load()).data?.status.issues.next;
    await create('SIS doing');
    await changeIssue(database, ada, 'SIS-9', { title: 'Rest', status: 'SIS todo' });
    expect((await load(next)).data?.status.issues.issues).toEqual([{ id: 'SIS-51' }]);
  });

  test('refuses an `after` that is made up or belongs to another status', async () => {
    await createInOrder(PART_SIZE + 1);
    const next = (await load()).data?.status.issues.next;
    expect(codeOf(await load(next, 'SIS doing'))).toBe('INVALID_INPUT');
    expect(codeOf(await load('nothing'))).toBe('INVALID_INPUT');
    for (const id of ['nothing', '\0']) expect(codeOf(await load(null, id))).toBe('NOT_FOUND');
  });

  test('counts a larger first against the query cost limit', async () => {
    await createInOrder(1);
    const askProject = (first: number) =>
      send(
        'query ($first: Int) { project(prefix: "SIS") { statuses { issues(first: $first) { issues { id } } } } }',
        { first },
      );
    expect(codeOf(await askProject(PART_SIZE))).toBeUndefined();
    expect(codeOf(await askProject(MAX_PART_SIZE))).toBe('QUERY_TOO_LARGE');
    const one = await send(
      `query { status(id: "SIS todo") { issueCount issues(first: ${MAX_PART_SIZE.toString()}) { next issues { id title priority assignee { name email } } } } }`,
    );
    expect(one.errors).toBeUndefined();
  });

  test('gives a full board at once, within the query limits', async () => {
    await createInOrder(3);
    await create('ZEUS todo', 'ZEUS');
    const countQueries = async (prefix: string) => {
      const spy = vi.spyOn(database.$client, 'query');
      const answer = await send(`{ project(prefix: "${prefix}") {
        id name color prefix archivedAt
        statuses { id name category color issueCount issues {
          next issues { id title priority assignee { name email } }
        } }
      } }`);
      const queries = spy.mock.calls.length;
      spy.mockRestore();
      return { queries, answer };
    };
    const { answer, queries } = await countQueries('SIS');
    expect(answer.errors).toBeUndefined();
    const columns = answer.data?.project.statuses.map((status) => [
      status.issueCount,
      status.issues.issues.map(({ id }) => id),
    ]);
    expect(columns).toEqual([[3, ['SIS-1', 'SIS-2', 'SIS-3']], [0, []], [0, []]]);
    // As many for three statuses as for one.
    await database.delete(statuses).where(eq(statuses.name, 'doing'));
    await database.delete(statuses).where(eq(statuses.name, 'done'));
    expect((await countQueries('ZEUS')).queries).toBe(queries);
  });

  test('is refused while signed out, also from the other APIs', async () => {
    const refusal = { code: 'NOT_SIGNED_IN' };
    await expect(listIssues(database, undefined, ['SIS todo'])).rejects.toMatchObject(refusal);
    await expect(countIssues(database, undefined, ['SIS todo'])).rejects.toMatchObject(refusal);
    await expect(findAnyStatus(database, undefined, 'SIS todo')).rejects.toMatchObject(refusal);
  });
});
