import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { changeIssue } from './change-issue.ts';
import { createIssue } from './create-issue.ts';
import { deleteIssue } from './delete-issue.ts';
import { issues } from './issues-tables.ts';
import { countOpenIssues } from './issues.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const LONG_AGO = new Date('2026-01-01');
let headers: Record<string, string>;
let ada: Account;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const person = { name: 'Zeus', email: 'zeus@example.com', emailVerified: false };
  await database.insert(accounts).values({ ...person, id: 'zeus', createdAt: LONG_AGO, updatedAt: LONG_AGO });
  const [found] = await database.select().from(accounts).where(eq(accounts.email, ADA.email));
  if (!found) throw new Error('Setup made no account');
  ada = found;
  for (const id of ['SIS', 'ZEUS']) {
    await database.insert(projects).values({ id, name: id, color: 'blue', prefix: id, createdAt: LONG_AGO });
    const rows = (['not_started', 'done'] as const).map((category, position) => {
      const name = `${id} ${category}`;
      return { id: name, projectId: id, name, category, color: 'gray', position, isBacklog: position === 0 } as const;
    });
    await database.insert(statuses).values(rows);
  }
  await create('Push the boulder', 'It is heavy.');
});

const create = (title: string, description = '') =>
  createIssue(database, ada, { project: 'SIS', title, description });

interface Answer {
  data?: { changeIssue: Record<string, unknown>; deleteIssue: string; issue: Record<string, unknown> } | null;
  errors?: { extensions: { code: string } }[];
}
const FIELDS = `id title description descriptionVersion descriptionChangedBy { name }
  priority status { id } assignee { email } canDelete`;
const send = async (query: string, variables = {}, as = headers) =>
  (await (await ask(query, as, variables)).json()) as Answer;
/** Sends only the given arguments, because one that is null means something else. */
const sendChange = (changes: object, id = 'sis-1', as = headers) => {
  const types: Record<string, string> = { status: 'ID', priority: 'Priority', descriptionVersion: 'Int' };
  const names = Object.keys(changes);
  const declared = names.map((name) => `, $${name}: ${types[name] ?? 'String'}`).join('');
  const passed = names.map((name) => `, ${name}: $${name}`).join('');
  const query = `mutation ($id: ID!${declared}) { changeIssue(id: $id${passed}) { ${FIELDS} } }`;
  return send(query, { id, ...changes }, as);
};
const sendDelete = (id = 'sis-1', as = headers) =>
  send('mutation ($id: ID!) { deleteIssue(id: $id) }', { id }, as);
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const readRow = async (number = 1) =>
  (await database.select().from(issues).where(eq(issues.number, number)))[0];
const makeMember = (createdBy: string | null) =>
  Promise.all([
    database.update(accounts).set({ role: 'member' }).where(eq(accounts.id, ada.id)),
    database.update(issues).set({ createdBy }),
  ]);
const archive = () => database.update(projects).set({ archivedAt: new Date() });

describe('changing an issue', () => {
  test.each([
    [{ title: ' Push it again ' }, { title: 'Push it again' }],
    [{ priority: 'URGENT' }, { priority: 'URGENT' }],
    [{ status: 'SIS done' }, { status: { id: 'SIS done' } }],
    [{ assignee: ' Zeus@example.com' }, { assignee: { email: 'zeus@example.com' } }],
    [
      { description: '', descriptionVersion: 1 },
      { description: '', descriptionVersion: 2 },
    ],
    [
      { title: 'Rest', status: 'SIS done', priority: 'LOW' },
      { title: 'Rest', status: { id: 'SIS done' }, priority: 'LOW' },
    ],
  ])('%j changes only that', async (changes, expected) => {
    await database.update(issues).set({ updatedAt: LONG_AGO });
    const before = {
      id: 'SIS-1',
      title: 'Push the boulder',
      description: 'It is heavy.',
      descriptionVersion: 1,
      descriptionChangedBy: { name: ADA.name },
      priority: 'NONE',
      status: { id: 'SIS not_started' },
      assignee: null,
      canDelete: true,
    };
    const { data } = await sendChange(changes);
    expect(data?.changeIssue).toEqual({ ...before, ...expected });
    expect((await send(`{ issue(id: "SIS-1") { ${FIELDS} } }`)).data?.issue).toEqual(data?.changeIssue);
    expect((await readRow())?.updatedAt.getTime()).toBeGreaterThan(LONG_AGO.getTime());
  });

  test('null removes the assignee, and leaving it out keeps it', async () => {
    await sendChange({ assignee: ADA.email });
    expect((await sendChange({ title: 'Push' })).data?.changeIssue['assignee']).toEqual({ email: ADA.email });
    expect((await sendChange({ assignee: null })).data?.changeIssue['assignee']).toBeNull();
  });

  test('null is refused for anything else, also from the other APIs', async () => {
    const cleared = changeIssue(database, ada, 'SIS-1', { status: null });
    await expect(cleared).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  test('what it already has changes nothing, also not its place or its date', async () => {
    await create('Rest');
    await database.update(issues).set({ updatedAt: LONG_AGO });
    const before = await readRow();
    const same = {
      title: 'Push the boulder',
      description: 'It is heavy.',
      descriptionVersion: 1,
      status: 'SIS not_started',
      priority: 'NONE',
      assignee: null,
    };
    expect(codeOf(await sendChange(same))).toBeUndefined();
    expect(await readRow()).toEqual(before);
  });

  test('is for every member', async () => {
    await makeMember('zeus');
    expect(codeOf(await sendChange({ title: 'Push' }))).toBeUndefined();
  });

  test.each([
    [{ title: '' }, 'INVALID_INPUT'],
    [{ status: null }, 'INVALID_INPUT'],
    [{ priority: null }, 'INVALID_INPUT'],
    [{ description: 'New' }, 'INVALID_INPUT'],
    [{ description: 'It is heavy.' }, 'INVALID_INPUT'],
    [{ description: 'New', descriptionVersion: 0 }, 'INVALID_INPUT'],
    [{ description: 'New', descriptionVersion: 2 }, 'DESCRIPTION_CHANGED'],
    [{ status: 'ZEUS done' }, 'STATUS_UNKNOWN'],
    [{ assignee: 'nobody@example.com' }, 'ACCOUNT_UNKNOWN'],
  ])('refuses %j, and then saves none of the other changes', async (changes, code) => {
    const before = await readRow();
    expect(codeOf(await sendChange({ title: 'Rest', priority: 'HIGH', ...changes }))).toBe(code);
    expect(await readRow()).toEqual(before);
  });

  test('a new status puts it at the top there, and the number of open issues follows', async () => {
    for (const title of ['Second', 'Third']) await create(title);
    for (const id of ['SIS-2', 'SIS-1']) await sendChange({ status: 'SIS done' }, id);
    const done = await database
      .select({ number: issues.number })
      .from(issues)
      .where(eq(issues.statusId, 'SIS done'))
      .orderBy(asc(issues.position));
    expect(done).toEqual([{ number: 1 }, { number: 2 }]);
    expect(await countOpenIssues(database, ada, ['SIS'])).toEqual([1]);
  });
});

describe('a description that two people change', () => {
  test('is saved for the first, and the second learns about the newer one', async () => {
    const texts = ['One', 'Two'];
    const answers = await Promise.all(
      texts.map((description) => sendChange({ description, descriptionVersion: 1 })),
    );
    expect(answers.map(codeOf).toSorted()).toEqual(['DESCRIPTION_CHANGED', undefined]);
    const saved = texts[answers.findIndex(({ errors }) => !errors)];
    expect(await readRow()).toMatchObject({ description: saved, descriptionVersion: 2 });
  });

  test('says who changed it last, and when', async () => {
    await database
      .update(issues)
      .set({ descriptionChangedBy: 'zeus', descriptionChangedAt: LONG_AGO });
    await sendChange({ title: 'Push' });
    expect(await readRow()).toMatchObject({ descriptionChangedBy: 'zeus', descriptionChangedAt: LONG_AGO });
    await sendChange({ description: 'New', descriptionVersion: 1 });
    const row = await readRow();
    expect(row?.descriptionChangedBy).toBe(ada.id);
    expect(row?.descriptionChangedAt).toEqual(row?.updatedAt);
  });

  test('never conflicts with other changes, or with the same text sent again', async () => {
    await sendChange({ title: 'Push' });
    const change = { description: 'New', descriptionVersion: 1 };
    for (let time = 0; time < 2; time += 1) {
      expect((await sendChange(change)).data?.changeIssue['descriptionVersion']).toBe(2);
    }
  });
});

describe('deleting an issue', () => {
  test('is for admins, and nobody gets its ID again', async () => {
    await database.update(issues).set({ createdBy: 'zeus' });
    expect((await sendDelete()).data?.deleteIssue).toBe('SIS-1');
    expect(codeOf(await sendDelete())).toBe('NOT_FOUND');
    expect(await create('Rest')).toMatchObject({ number: 2 });
  });

  test('is for whoever created it', async () => {
    await makeMember(ada.id);
    expect((await sendDelete()).data?.deleteIssue).toBe('SIS-1');
  });

  test.each(['zeus', null])('is refused for others when %j created it, who can tell in advance', async (creator) => {
    await makeMember(creator);
    expect((await send('{ issue(id: "SIS-1") { canDelete } }')).data?.issue).toEqual({ canDelete: false });
    expect(codeOf(await sendDelete())).toBe('NOT_ALLOWED');
    expect(await readRow()).toBeDefined();
  });
});

describe('changing and deleting', () => {
  test('are refused in an archived project', async () => {
    await archive();
    expect(codeOf(await sendChange({ title: 'Rest' }))).toBe('PROJECT_ARCHIVED');
    expect(codeOf(await sendDelete())).toBe('PROJECT_ARCHIVED');
    const { data } = await send('{ issue(id: "SIS-1") { title canDelete } }');
    expect(data?.issue).toEqual({ title: 'Push the boulder', canDelete: false });
  });

  test('are refused if someone deletes the issue at the same moment', async () => {
    const lock = "select from project where id = 'SIS' for update";
    const remove = "delete from issue where project_id = 'SIS'";
    const change = () => sendChange({ title: 'Rest' });
    expect(codeOf(await changeWhileWaiting(lock, change, remove))).toBe('NOT_FOUND');
    await create('Rest');
    expect(codeOf(await changeWhileWaiting(lock, () => sendDelete('SIS-2'), remove))).toBe('NOT_FOUND');
  });

  test('are refused while signed out, and for an unknown issue', async () => {
    expect(codeOf(await sendChange({ title: 'Rest' }, 'SIS-1', {}))).toBe('NOT_SIGNED_IN');
    expect(codeOf(await sendDelete('SIS-1', {}))).toBe('NOT_SIGNED_IN');
    // The features themselves refuse too, for the other APIs.
    const refusal = { code: 'NOT_SIGNED_IN' };
    await expect(changeIssue(database, undefined, 'SIS-1', {})).rejects.toMatchObject(refusal);
    await expect(deleteIssue(database, undefined, 'SIS-1')).rejects.toMatchObject(refusal);
    expect(codeOf(await sendChange({ title: 'Rest' }, 'SIS-9'))).toBe('NOT_FOUND');
    expect(codeOf(await sendDelete('SIS-9'))).toBe('NOT_FOUND');
  });
});
