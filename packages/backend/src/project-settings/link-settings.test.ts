import { eq } from 'drizzle-orm';
import { beforeEach, expect, test } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import type { Account } from '../accounts/accounts.ts';
import { createProject } from '../projects/create-project.ts';
import { projects } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
let headers: Record<string, string>;
let ada: Account;
let projectId: string;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  const [found] = await database.select().from(accounts);
  if (!found) throw new Error('Setup made no account');
  ada = found;
  projectId = (await createProject(database, ada, { name: 'Sisyphus', prefix: 'SIS', color: 'blue' })).id;
});

interface Link { id: string; name: string | null; url: string }
interface Answer { data?: { link: Link; project: { links: Link[] } }; errors?: { extensions: { code: string } }[] }
const send = async (query: string, variables: object, as = headers) => (await (await ask(query, as, variables)).json()) as Answer;
const add = (details: object, as = headers) =>
  send('mutation ($projectId: ID!, $url: String!, $name: String) { link: addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }', { projectId, url: 'example.com', ...details }, as);
const change = (id: string, changes: object, as = headers) =>
  send('mutation ($id: ID!, $url: String, $name: String) { link: changeProjectLink(id: $id, url: $url, name: $name) { id name url } }', { id, ...changes }, as);
const remove = (id: string, as = headers) =>
  send('mutation ($id: ID!) { link: removeProjectLink(id: $id) { id name url } }', { id }, as);
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;
const list = async () => (await send('{ project(prefix: "SIS") { links { id name url } } }', {})).data?.project.links ?? [];

test('adds, normalizes, changes and removes links in order', async () => {
  const first = (await add({ url: ' example.com ', name: ' Docs ' })).data?.link;
  const second = (await add({ url: 'http://nas:8080', name: '  ' })).data?.link;
  const third = (await add({ url: 'wiki.local:8080/page' })).data?.link;
  if (!first || !second || !third) throw new Error('Expected links');
  expect([first.url, first.name, second.url, second.name, third.url]).toEqual([
    'https://example.com', 'Docs', 'http://nas:8080', null, 'https://wiki.local:8080/page',
  ]);
  expect(await list()).toEqual([first, second, third]);
  expect((await change(first.id, { url: 'github.com/a/b', name: ' ' })).data?.link).toEqual({
    id: first.id, name: null, url: 'https://github.com/a/b',
  });
  expect((await remove(second.id)).data?.link.id).toBe(second.id);
  expect((await list()).map((l) => l.id)).toEqual([first.id, third.id]);
});

test('refuses a 21st link, also when two admins add one at the same time', async () => {
  for (let i = 1; i <= 19; i += 1) await add({ url: `https://example.com/${i.toString()}` });
  const codes = (await Promise.all([add({ url: 'one.example.com' }), add({ url: 'two.example.com' })])).map(codeOf);
  expect(codes.toSorted()).toEqual(['TOO_MANY_LINKS', undefined]);
  expect(await list()).toHaveLength(20);
});

test('refuses missing targets, concurrent removals and archived projects', async () => {
  const added = (await add({ url: 'example.com' })).data?.link;
  if (!added) throw new Error('Expected a link');
  for (const u of ['none', 'a\0']) expect([codeOf(await add({ projectId: u })), codeOf(await change(u, { name: 'X' })), codeOf(await remove(u))]).toEqual(['NOT_FOUND', 'NOT_FOUND', 'NOT_FOUND']);
  expect(codeOf(await changeWhileWaiting(`select from project where id = '${projectId}' for update`, () => change(added.id, { name: 'X' }), `delete from project_link where id = '${added.id}'`))).toBe('NOT_FOUND');
  const kept = (await add({ url: 'example.com' })).data?.link;
  if (!kept) throw new Error('Expected a link');
  await database.update(projects).set({ archivedAt: new Date() }).where(eq(projects.id, projectId));
  expect([codeOf(await add({})), codeOf(await change(kept.id, { name: 'X' })), codeOf(await remove(kept.id))]).toEqual(['PROJECT_ARCHIVED', 'PROJECT_ARCHIVED', 'PROJECT_ARCHIVED']);
});

test('refuses invalid addresses, names, members and signed-out requests', async () => {
  const added = (await add({ url: 'example.com' })).data?.link;
  if (!added) throw new Error('Expected a link');
  for (const url of ['wiki', 'javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'https://u:p@example.com']) expect([codeOf(await add({ url })), codeOf(await change(added.id, { url }))]).toEqual(['INVALID_INPUT', 'INVALID_INPUT']);
  for (const name of ['a\nb', 'a'.repeat(101)]) expect([codeOf(await add({ name })), codeOf(await change(added.id, { name }))]).toEqual(['INVALID_INPUT', 'INVALID_INPUT']);
  await database.update(accounts).set({ role: 'member' });
  for (const [as, code] of [[headers, 'NOT_ALLOWED'], [{}, 'NOT_SIGNED_IN']] as const) expect([codeOf(await add({}, as)), codeOf(await change(added.id, { name: 'X' }, as)), codeOf(await remove(added.id, as))]).toEqual([code, code, code]);
});
