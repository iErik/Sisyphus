import { beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { projects, statuses } from './projects-tables.ts';
import { findProject, listProjects, listStatuses } from './projects.ts';

const { database, post, ask } = useAccountsApp();
const ARCHIVED_AT = '2027-01-31T12:00:00.000Z';
let headers: Record<string, string>;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
});

interface Answer {
  data?: { projects: { prefix: string; statuses: { name: string }[] }[]; project: unknown };
  errors?: { extensions: { code: string } }[];
}
const send = async (query: string, as = headers) => (await (await ask(query, as)).json()) as Answer;
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;

/** Adds a project, with its prefix as the ID. */
function add(prefix: string, more: Partial<typeof projects.$inferInsert> = {}) {
  const project = { id: prefix, name: prefix, color: 'blue', prefix, createdAt: new Date() } as const;
  return database.insert(projects).values({ ...project, ...more });
}

function addStatus(projectId: string, id: string, position: number) {
  const status = { id, projectId, name: id, category: 'active', color: 'clay', position } as const;
  return database.insert(statuses).values(status);
}

describe('the list of projects', () => {
  const listPrefixes = async (args = '') =>
    (await send(`{ projects${args} { prefix } }`)).data?.projects.map(({ prefix }) => prefix);

  test('is ordered by name, whatever the capitals and accents, and then by prefix', async () => {
    await add('ZOE', { name: 'zoe' });
    await add('BOB', { name: 'Bob' });
    await add('ABEL', { name: 'ábel' });
    await add('ADA2', { name: 'Ada' });
    await add('ADA', { name: 'Ada' });
    // Comes last if the language of the test database decides.
    await add('ROCK', { name: '🪨 Rocks' });
    expect(await listPrefixes()).toEqual(['ROCK', 'ABEL', 'ADA', 'ADA2', 'BOB', 'ZOE']);
  });

  test('has archived projects only when asked for', async () => {
    await add('NEW');
    await add('OLD', { archivedAt: new Date(ARCHIVED_AT) });
    expect(await listPrefixes()).toEqual(['NEW']);
    expect(await listPrefixes('(includeArchived: true)')).toEqual(['NEW', 'OLD']);
    // What a client sends when it leaves its own variable empty.
    expect(await listPrefixes('(includeArchived: null)')).toEqual(['NEW']);
  });

  test("gives each project its own statuses, in the board's order", async () => {
    await add('AAA');
    await add('BBB');
    await add('CCC');
    await addStatus('BBB', 'last', 3);
    await addStatus('AAA', 'only', 2);
    await addStatus('BBB', 'first', 1);
    // The same place, so the ID decides.
    for (const id of ['m3', 'm1', 'm5', 'm2', 'm4']) await addStatus('BBB', id, 2);
    const { data } = await send('{ projects { prefix statuses { name } } }');
    expect(data?.projects.map((project) => project.statuses.map(({ name }) => name))).toEqual([
      ['only'],
      ['first', 'm1', 'm2', 'm3', 'm4', 'm5', 'last'],
      [],
    ]);
  });

  test('needs as many database queries for ten projects as for one', async () => {
    const countQueries = async () => {
      const spy = vi.spyOn(database.$client, 'query');
      const { data } = await send('{ projects { statuses { name } } }');
      const count = spy.mock.calls.length;
      spy.mockRestore();
      return { count, statuses: data?.projects.flatMap((project) => project.statuses).length };
    };
    await add('P0');
    await addStatus('P0', 's0', 1);
    const one = await countQueries();
    expect(one.statuses).toBe(1);
    expect(one.count).toBeGreaterThanOrEqual(2);
    for (let n = 1; n < 10; n += 1) {
      await add(`P${n.toString()}`);
      await addStatus(`P${n.toString()}`, `s${n.toString()}`, 1);
    }
    expect(await countQueries()).toEqual({ count: one.count, statuses: 10 });
  });
});

describe('one project', () => {
  const sendFind = (prefix: string, as?: Record<string, string>) =>
    send(
      `{ project(prefix: ${JSON.stringify(prefix)}) {
        id name description color prefix archivedAt statuses { id name category color }
      } }`,
      as,
    );

  test('is found by its prefix, in capitals or not', async () => {
    await add('SIS', { name: 'Sisyphus', description: 'Push it up.' });
    await addStatus('SIS', 'Doing', 1);
    const project = {
      id: 'SIS',
      name: 'Sisyphus',
      description: 'Push it up.',
      color: 'BLUE',
      prefix: 'SIS',
      archivedAt: null,
      statuses: [{ id: 'Doing', name: 'Doing', category: 'ACTIVE', color: 'CLAY' }],
    };
    expect(await sendFind('SIS')).toEqual({ data: { project } });
    expect(await sendFind('sis')).toEqual({ data: { project } });
  });

  test("is also found when it's archived", async () => {
    await add('OLD', { archivedAt: new Date(ARCHIVED_AT) });
    expect((await sendFind('OLD')).data?.project).toMatchObject({ archivedAt: ARCHIVED_AT });
  });

  test.each(['SI', 'SISY', '', 'S%', 'SIS\0'])('is not found with the prefix %j', async (prefix) => {
    await add('SIS');
    expect(codeOf(await sendFind(prefix))).toBe('NOT_FOUND');
  });
});

describe('who may read projects', () => {
  test('members see the same as admins', async () => {
    await add('SIS');
    await addStatus('SIS', 'Doing', 1);
    const query = '{ projects { prefix statuses { name } } project(prefix: "SIS") { name } }';
    const asAdmin = await send(query);
    expect(asAdmin.data?.projects).toEqual([{ prefix: 'SIS', statuses: [{ name: 'Doing' }] }]);
    await database.update(accounts).set({ role: 'member' });
    expect(await send(query)).toEqual(asAdmin);
  });

  test('nobody does while signed out', async () => {
    await add('SIS');
    expect(codeOf(await send('{ projects { name } }', {}))).toBe('NOT_SIGNED_IN');
    expect(codeOf(await send('{ project(prefix: "SIS") { name } }', {}))).toBe('NOT_SIGNED_IN');
    // The feature itself refuses too, for the other APIs.
    const refusal = { code: 'NOT_SIGNED_IN' };
    await expect(listProjects(database, undefined)).rejects.toMatchObject(refusal);
    await expect(findProject(database, undefined, 'SIS')).rejects.toMatchObject(refusal);
    await expect(findProject(database, undefined, '')).rejects.toMatchObject(refusal);
    await expect(listStatuses(database, undefined, ['SIS'])).rejects.toMatchObject(refusal);
  });
});

describe('the database', () => {
  test.each(['AB', 'V2', 'ABC123'])('stores the prefix %j', async (prefix) => {
    await expect(add(prefix)).resolves.toBeDefined();
  });

  test.each(['', 'A', 'ABCDEFG', '2V', 'sis', 'SI-S', 'ÁB', 'SIS\n'])(
    'refuses the prefix %j',
    async (prefix) => {
      await expect(add(prefix)).rejects.toMatchObject({
        cause: { constraint: 'project_prefix_is_valid' },
      });
    },
  );

  test('refuses a prefix that another project has, also an archived one', async () => {
    await add('SIS', { archivedAt: new Date(ARCHIVED_AT) });
    await expect(add('SIS', { id: 'another' })).rejects.toMatchObject({
      cause: { constraint: 'project_prefix_unique' },
    });
  });
});
