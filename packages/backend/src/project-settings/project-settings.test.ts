import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { createIssue } from '../issues/create-issue.ts';
import { deleteIssue } from '../issues/delete-issue.ts';
import { issues } from '../issues/issues-tables.ts';
import { createProject } from '../projects/create-project.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const LOCKED = "The prefix can't change, because this project has issues that use it.";
let headers: Record<string, string>;
let ada: Account;
let id: string;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const [found] = await database.select().from(accounts);
  if (!found) throw new Error('Setup made no account');
  ada = found;
  ({ id } = await create('Sisyphus', 'SIS'));
  await create('Zeus', 'ZEUS');
});

const create = (name: string, prefix: string) =>
  createProject(database, ada, { name, prefix, color: 'blue', description: 'Uphill.' });
const addIssue = (project = 'SIS') => createIssue(database, ada, { project, title: 'Push' });
const archive = (prefix: string) =>
  database.update(projects).set({ archivedAt: new Date() }).where(eq(projects.prefix, prefix));
const read = async () => (await database.select().from(projects).where(eq(projects.id, id)))[0];

interface Answer {
  data?: { changeProject: Record<string, unknown> };
  errors?: { message: string; extensions: { code: string } }[];
}
const change = async (changes: object, as = headers) => {
  const query = `mutation ($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {
    changeProject(id: $id, name: $name, description: $description, color: $color, prefix: $prefix) { id name color prefix description hasIssues }
  }`;
  return (await (await ask(query, as, { id, ...changes })).json()) as Answer;
};
const problemOf = ({ errors }: Pick<Answer, 'errors'>) => errors?.map(({ message, extensions }) => [extensions.code, message])[0];
const codeOf = (answer: Pick<Answer, 'errors'>) => problemOf(answer)?.[0];

describe('changing a project', () => {
  test('saves the name, color and prefix together, and keeps the rest', async () => {
    const { data } = await change({ name: ' Boulder ', color: 'PINK', prefix: 'bldr' });
    const changed = { id, name: 'Boulder', color: 'PINK', prefix: 'BLDR', description: 'Uphill.', hasIssues: false };
    expect(data?.changeProject).toEqual(changed);
    expect(await read()).toMatchObject({ name: 'Boulder', color: 'pink', prefix: 'BLDR' });
    expect((await addIssue('BLDR')).number).toBe(1);
  });

  test.each([{}, { name: null, description: null, color: null, prefix: null }, { description: ' Uphill. ' }, { name: 'Sisyphus', color: 'BLUE', prefix: 'sis' }])(
    'changes nothing with %j',
    async (changes) => {
      const before = await read();
      expect((await change(changes)).errors).toBeUndefined();
      expect(await read()).toEqual(before);
    },
  );

  test.each([
    ['name', { name: ' ' }],
    ['name', { name: 'a\nb' }],
    ['description', { description: 'a'.repeat(1001) }],
    ['description', { description: 'a\0' }],
    ['issue prefix', { prefix: 'S' }],
    ['issue prefix', { prefix: 'ß' }],
  ])('refuses a wrong %s, and saves nothing', async (field, wrong) => {
    const before = await read();
    const [code, message] = problemOf(await change({ color: 'PINK', ...wrong })) ?? [];
    expect([code, message]).toEqual(['INVALID_INPUT', expect.stringContaining(`The ${field} must`)]);
    expect(await read()).toEqual(before);
  });

  test('changes the description, removes an empty one, and keeps the rest', async () => {
    const before = await read();
    for (const [typed, stored] of [[' Uphill,\nagain. ', 'Uphill,\nagain.'], [' \n', null], ['', null]] as const) {
      expect((await change({ description: typed })).data?.changeProject).toMatchObject({ name: 'Sisyphus', description: stored });
      expect(await read()).toEqual({ ...before, description: stored });
    }
  });

  test('names the project that has the prefix, also an archived one, and saves nothing', async () => {
    const taken = (which: string) => ['PREFIX_IN_USE', `${which} uses this prefix. Choose another one.`];
    expect(problemOf(await change({ name: 'Boulder', prefix: 'zeus' }))).toEqual(taken('Zeus'));
    await archive('ZEUS');
    expect(problemOf(await change({ name: 'Boulder', prefix: 'zeus' }))).toEqual(taken('Zeus, an archived project,'));
    expect(await read()).toMatchObject({ name: 'Sisyphus', prefix: 'SIS' });
  });

  test('refuses a prefix that another project gets at the same moment', async () => {
    const take = `update project set prefix = 'BLDR' where prefix = 'ZEUS'`;
    const answer = await changeWhileWaiting(take, () => change({ prefix: 'BLDR' }));
    expect(problemOf(answer)).toEqual(['PREFIX_IN_USE', 'Zeus uses this prefix. Choose another one.']);
  });

  test('refuses changes to an archived project, and finds none with an unknown ID', async () => {
    await archive('SIS');
    expect(codeOf(await change({ name: 'Boulder' }))).toBe('PROJECT_ARCHIVED');
    expect(codeOf(await change({ id: 'SIS', name: 'Boulder' }))).toBe('NOT_FOUND');
    expect(codeOf(await change({ id: '\0', name: 'Boulder' }))).toBe('NOT_FOUND');
  });

  test.each([{ name: 'Boulder' }, { description: '' }, { color: 'PINK' }, { prefix: 'BLDR' }])('refuses a member %j', async (changes) => {
    const before = await read();
    await database.update(accounts).set({ role: 'member' });
    expect(codeOf(await change(changes))).toBe('NOT_ALLOWED');
    expect(codeOf(await change(changes, {}))).toBe('NOT_SIGNED_IN');
    expect(await read()).toEqual(before);
  });
});

describe('archiving a project', () => {
  const send = async (name: 'archiveProject' | 'restoreProject', as = headers, project = id) => {
    const answer = await ask(`mutation ($id: ID!) { ${name}(id: $id) { prefix archivedAt } }`, as, { id: project });
    return (await answer.json()) as { data?: Record<string, { archivedAt: string | null }>; errors?: Answer['errors'] };
  };

  test('locks its issues and settings until it is restored', async () => {
    await addIssue();
    const { data } = await send('archiveProject');
    const archivedAt = (await read())?.archivedAt?.toISOString();
    expect(data?.['archiveProject']).toEqual({ prefix: 'SIS', archivedAt });
    expect(archivedAt).toBeDefined();
    await expect(addIssue()).rejects.toMatchObject({ code: 'PROJECT_ARCHIVED' });
    expect(codeOf(await change({ name: 'Boulder' }))).toBe('PROJECT_ARCHIVED');
    expect((await send('restoreProject')).data?.['restoreProject']).toEqual({ prefix: 'SIS', archivedAt: null });
    expect((await addIssue()).number).toBe(2);
    expect((await change({ name: 'Boulder' })).errors).toBeUndefined();
  });

  test('changes nothing the second time, and keeps the first date', async () => {
    const before = await read();
    expect((await send('restoreProject')).errors).toBeUndefined();
    expect(await read()).toEqual(before);
    await archive('SIS');
    const archived = await read();
    expect((await send('archiveProject')).errors).toBeUndefined();
    expect(await read()).toEqual(archived);
  });

  test('waits for an issue that someone creates at the same moment', async () => {
    const create = `select from project where id = '${id}' for no key update`;
    expect((await changeWhileWaiting(create, () => send('archiveProject'))).errors).toBeUndefined();
    expect((await read())?.archivedAt).not.toBeNull();
  });

  test.each(['archiveProject', 'restoreProject'] as const)('%s is only for admins, and needs a project', async (name) => {
    if (name === 'restoreProject') await archive('SIS');
    const before = await read();
    for (const unknown of ['SIS', '\0']) expect(codeOf(await send(name, headers, unknown))).toBe('NOT_FOUND');
    await database.update(accounts).set({ role: 'member' });
    expect(codeOf(await send(name))).toBe('NOT_ALLOWED');
    expect(codeOf(await send(name, {}))).toBe('NOT_SIGNED_IN');
    expect(await read()).toEqual(before);
  });
});

describe('the prefix of a project with issues', () => {
  test('is locked, but everything else can change', async () => {
    await addIssue();
    expect(problemOf(await change({ name: 'Boulder', prefix: 'BLDR' }))).toEqual(['PREFIX_LOCKED', LOCKED]);
    expect(await read()).toMatchObject({ name: 'Sisyphus', prefix: 'SIS' });
    // The same one doesn't count as a change.
    const { data } = await change({ name: 'Boulder', prefix: 'SIS' });
    expect(data?.changeProject).toMatchObject({ name: 'Boulder', prefix: 'SIS', hasIssues: true });
  });

  test('can change once every issue is deleted, and the numbers go on', async () => {
    await addIssue();
    await addIssue();
    for (const issue of ['SIS-1', 'SIS-2']) await deleteIssue(database, ada, issue);
    expect((await change({ prefix: 'BLDR' })).data?.changeProject).toMatchObject({ prefix: 'BLDR', hasIssues: false });
    expect((await addIssue('BLDR')).number).toBe(3);
  });

  test('stays when someone creates an issue at the same moment', async () => {
    await addIssue('ZEUS');
    const create = `select from project where id = '${id}' for no key update;
      update issue set project_id = '${id}', status_id = (select id from status where project_id = '${id}' limit 1)`;
    const answer = await changeWhileWaiting(create, () => change({ prefix: 'BLDR' }));
    expect(codeOf(answer)).toBe('PREFIX_LOCKED');
    expect((await read())?.prefix).toBe('SIS');
  });

  test('never ends up on an issue that someone creates while it changes', async () => {
    const rename = `update project set prefix = 'BLDR' where id = '${id}'`;
    await expect(changeWhileWaiting(rename, () => addIssue())).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await database.$count(issues)).toBe(0);
  });
});

test('tells which projects have issues', async () => {
  const query = async () => {
    const answer = await ask('{ projects { prefix hasIssues } }', headers);
    return ((await answer.json()) as { data: { projects: object[] } }).data.projects;
  };
  await addIssue('ZEUS');
  // Done and canceled issues count too, and members can ask as well.
  await database.update(statuses).set({ category: 'done' });
  await database.update(accounts).set({ role: 'member' });
  expect(await query()).toEqual([{ prefix: 'SIS', hasIssues: false }, { prefix: 'ZEUS', hasIssues: true }]);
});
