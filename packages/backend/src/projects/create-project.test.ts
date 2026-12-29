import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { createProject } from './create-project.ts';
import { projects, statuses } from './projects-tables.ts';
import { suggestPrefix } from './suggest-prefix.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const ADMIN = { id: '1', name: 'Ada', email: ADA.email, role: 'admin' } as const;
let headers: Record<string, string>;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
});

interface Answer {
  data?: { createProject: Record<string, unknown>; suggestedPrefix: string };
  errors?: { message: string; extensions: { code: string } }[];
}
const READING = { name: 'Reading list', prefix: 'READ' };
const sendCreate = async (details: object, as = headers) => {
  const query = `mutation ($name: String!, $description: String, $prefix: String!) {
    createProject(name: $name, description: $description, color: PINK, prefix: $prefix) {
      name description color prefix archivedAt statuses { name category color }
    }
  }`;
  return (await (await ask(query, as, { ...READING, ...details })).json()) as Answer;
};
const sendSuggest = async (name: string, as = headers) => {
  const query = 'query ($name: String!) { suggestedPrefix(name: $name) }';
  return (await (await ask(query, as, { name })).json()) as Answer;
};
const problemOf = ({ errors }: Answer) => errors?.map(({ message, extensions }) => [extensions.code, message])[0];

/** Adds a project directly, with its prefix as the ID and the name. */
const add = (prefix: string, archivedAt?: Date) =>
  database
    .insert(projects)
    .values({ id: prefix, name: prefix, color: 'blue', prefix, createdAt: new Date(), archivedAt });

describe('creating a project', () => {
  test('gives it the six statuses, in order', async () => {
    const { data } = await sendCreate({ name: ' Reading list ', description: 'Books.\nArticles.', prefix: 'read' });
    expect(data?.createProject).toEqual({
      name: 'Reading list',
      description: 'Books.\nArticles.',
      color: 'PINK',
      prefix: 'READ',
      archivedAt: null,
      statuses: [
        { name: 'Backlog', category: 'NOT_STARTED', color: 'GRAY' },
        { name: 'To do', category: 'NOT_STARTED', color: 'BLUE' },
        { name: 'In progress', category: 'ACTIVE', color: 'ORANGE' },
        { name: 'In review', category: 'ACTIVE', color: 'PURPLE' },
        { name: 'Done', category: 'DONE', color: 'GREEN' },
        { name: 'Canceled', category: 'CANCELED', color: 'CLAY' },
      ],
    });
  });

  test.each([undefined, null, ' \n '])('stores the description %j as none', async (description) => {
    expect((await sendCreate({ description })).data?.createProject['description']).toBeNull();
  });

  test.each([
    [{ name: ' ' }, 'The name must have 1 to 100 characters, on one line.'],
    [{ description: 'a'.repeat(1001) }, 'The description must have at most 1000 characters.'],
    [
      { prefix: 'R' },
      'The issue prefix must have 2 to 6 letters or numbers, starting with a letter.',
    ],
  ])('refuses %j', async (details, rule) => {
    expect(problemOf(await sendCreate(details))).toEqual(['INVALID_INPUT', rule]);
    expect(await database.$count(projects)).toBe(0);
  });

  test('refuses a prefix that is taken, and says by which project', async () => {
    await sendCreate({});
    expect(problemOf(await sendCreate({ name: 'Ready', prefix: 'read' }))).toEqual([
      'PREFIX_IN_USE',
      'Reading list uses this prefix. Choose another one.',
    ]);
    await database.update(projects).set({ archivedAt: new Date() });
    expect(problemOf(await sendCreate({ name: 'Ready' }))).toEqual([
      'PREFIX_IN_USE',
      'Reading list, an archived project, uses this prefix. Choose another one.',
    ]);
    expect([await database.$count(projects), await database.$count(statuses)]).toEqual([1, 6]);
  });

  test('allows two projects with the same name', async () => {
    await sendCreate({});
    expect((await sendCreate({ prefix: 'LIST' })).data?.createProject['name']).toBe('Reading list');
  });

  test('refuses the second of two that get the same prefix at the same moment', async () => {
    const first = `insert into project (id, name, color, prefix, created_at)
      values ('1', 'First', 'blue', 'READ', now())`;
    const second = await changeWhileWaiting(first, () => sendCreate({}));
    expect(problemOf(second)).toEqual([
      'PREFIX_IN_USE',
      'First uses this prefix. Choose another one.',
    ]);
    expect(await database.$count(projects)).toBe(1);
  });

  test("leaves nothing behind if its statuses can't be saved", async () => {
    await database.$client.query("alter table status add constraint broken check (name <> 'Done')");
    try {
      await expect(createProject(database, ADMIN, { ...READING, color: 'pink' })).rejects.toThrow();
    } finally {
      await database.$client.query('alter table status drop constraint broken');
    }
    expect([await database.$count(projects), await database.$count(statuses)]).toEqual([0, 0]);
  });
});

describe('the suggested prefix', () => {
  test.each([
    ['Reading list', 'READ'],
    ['My app', 'MYAP'],
    ['Élan vital', 'ELAN'],
    ['2027 budget', 'BUDG'],
    ['V2', 'V2'],
    ['X', 'X2'],
    ['日本', 'PROJ'],
    ['42', 'PROJ'],
    ['', 'PROJ'],
  ])('for %j is %s, which a new project can have', async (name, prefix) => {
    expect((await sendSuggest(name)).data?.suggestedPrefix).toBe(prefix);
    expect((await sendCreate({ prefix })).data?.createProject['prefix']).toBe(prefix);
  });

  test('is never one that a project has, also an archived one', async () => {
    const suggest = async () => (await sendSuggest('Reading list')).data?.suggestedPrefix;
    await add('READ');
    expect(await suggest()).toBe('READ2');
    await add('READ2', new Date());
    expect(await suggest()).toBe('READ3');
    for (let number = 3; number < 100; number += 1) await add(`READ${number.toString()}`);
    // Fewer letters, so that it isn't too long.
    expect(await suggest()).toBe('REA100');
  });

  test('fails instead of searching forever when every number is taken', async () => {
    await database.$client.query(`insert into project (id, name, color, prefix, created_at)
      select prefix, prefix, 'blue', prefix, now() from (
        select left('READ', 6 - length(n::text)) || n as prefix from generate_series(2, 99999) n
        union select 'READ'
      ) as taken`);
    await expect(suggestPrefix(database, ADMIN, 'Reading list')).rejects.toThrow('READ');
  });
});

test('only admins can create a project and see a suggestion', async () => {
  const refuses = async (as: Record<string, string>, code: string) => {
    expect(problemOf(await sendCreate({}, as))?.[0]).toBe(code);
    expect(problemOf(await sendSuggest('Reading list', as))?.[0]).toBe(code);
  };
  await refuses({}, 'NOT_SIGNED_IN');
  await database.update(accounts).set({ role: 'member' });
  await refuses(headers, 'NOT_ALLOWED');
  // The features themselves refuse too, for the other APIs.
  const member = { ...ADMIN, role: 'member' } as const;
  await expect(createProject(database, member, { ...READING, color: 'pink' })).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
  });
  await expect(suggestPrefix(database, member, 'Reading list')).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
  });
  expect(await database.$count(projects)).toBe(0);
});
