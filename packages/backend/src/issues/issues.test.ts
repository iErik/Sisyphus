import { asc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { accounts } from '../accounts/accounts-tables.ts';
import { projects, statuses } from '../projects/projects-tables.ts';
import { ADA, browserHeaders, useAccountsApp } from '../testing/accounts-app.ts';
import { createIssue } from './create-issue.ts';
import { issues } from './issues-tables.ts';
import { countOpenIssues, findIssue } from './issues.ts';
import { lockProject } from './lock-project.ts';

const { database, post, ask, changeWhileWaiting } = useAccountsApp();
const CATEGORIES = ['not_started', 'active', 'done', 'canceled'] as const;
let headers: Record<string, string>;

beforeEach(async () => {
  headers = browserHeaders(await post('/auth/setup', ADA));
  await addProject('SIS');
});

/** Adds a project with one status for each category, such as "SIS active". */
async function addProject(prefix: string) {
  const now = new Date();
  await database
    .insert(projects)
    .values({ id: prefix, name: prefix, color: 'blue', prefix, createdAt: now });
  await database.insert(statuses).values(
    CATEGORIES.map((category, position) => {
      const name = `${prefix} ${category}`;
      return { id: name, projectId: prefix, name, category, color: 'gray', position, isBacklog: position === 0 } as const;
    }),
  );
}

interface Answer {
  data?: {
    createIssue: Record<string, unknown>;
    issue: Record<string, unknown>;
    projects: { prefix: string; openIssueCount: number }[];
  };
  errors?: { message: string; extensions: { code: string } }[];
}
const FIELDS = `id title description priority createdAt updatedAt
  project { prefix } status { name } assignee { email } createdBy { email }`;
const sendCreate = async (details: object = {}, as = headers) => {
  const query = `mutation (
    $project: String!, $title: String!, $description: String, $status: ID, $priority: Priority, $assignee: String
  ) {
    createIssue(
      project: $project, title: $title, description: $description,
      status: $status, priority: $priority, assignee: $assignee
    ) { ${FIELDS} }
  }`;
  const variables = { project: 'SIS', title: 'Push the boulder', ...details };
  return (await (await ask(query, as, variables)).json()) as Answer;
};
const send = async (query: string, as = headers) => (await (await ask(query, as)).json()) as Answer;
const sendFind = (id: string, as?: Record<string, string>) =>
  send(`{ issue(id: ${JSON.stringify(id)}) { ${FIELDS} } }`, as);
const codeOf = ({ errors }: Answer) => errors?.[0]?.extensions.code;

describe('creating an issue', () => {
  test('needs only a project and a title', async () => {
    const { data } = await sendCreate({ project: 'sis' });
    expect(data?.createIssue).toEqual({
      id: 'SIS-1',
      title: 'Push the boulder',
      description: '',
      priority: 'NONE',
      createdAt: expect.any(String) as string,
      updatedAt: data?.createIssue['createdAt'],
      project: { prefix: 'SIS' },
      status: { name: 'SIS not_started' },
      assignee: null,
      createdBy: { email: ADA.email },
    });
    expect((await sendFind('SIS-1')).data?.issue).toEqual(data?.createIssue);
  });

  test('saves everything it was given', async () => {
    const description = '    code  \n\n- [ ] Up\n';
    const { data } = await sendCreate({
      title: ' Roll down ',
      description,
      status: 'SIS active',
      priority: 'URGENT',
      assignee: ' ADA@example.com ',
    });
    expect(data?.createIssue).toMatchObject({
      title: 'Roll down',
      description,
      status: { name: 'SIS active' },
      priority: 'URGENT',
      assignee: { email: ADA.email },
    });
  });

  test('is for every member', async () => {
    await database.update(accounts).set({ role: 'member' });
    expect((await sendCreate()).data?.createIssue['id']).toBe('SIS-1');
  });

  test.each([
    [{ title: ' ' }, 'INVALID_INPUT'],
    [{ description: 'a'.repeat(100_001) }, 'INVALID_INPUT'],
    [{ project: 'NONE' }, 'NOT_FOUND'],
    [{ project: 'SIS\0' }, 'NOT_FOUND'],
    [{ status: 'ZEUS active' }, 'STATUS_UNKNOWN'],
    [{ status: 'nothing\0' }, 'STATUS_UNKNOWN'],
    [{ assignee: 'zeus@example.com' }, 'ACCOUNT_UNKNOWN'],
    [{ assignee: 'ada@example.com\0' }, 'ACCOUNT_UNKNOWN'],
  ])('refuses %j, and uses up no number', async (details, code) => {
    await addProject('ZEUS');
    expect(codeOf(await sendCreate(details))).toBe(code);
    expect((await sendCreate()).data?.createIssue['id']).toBe('SIS-1');
  });

  test('is refused in an archived project, whose issues can still be read', async () => {
    await sendCreate();
    await database.update(projects).set({ archivedAt: new Date() });
    expect(codeOf(await sendCreate())).toBe('PROJECT_ARCHIVED');
    expect((await sendFind('SIS-1')).data?.issue['title']).toBe('Push the boulder');
  });

  test('is refused if the project is archived at the same moment', async () => {
    const archive = "update project set archived_at = now() where id = 'SIS'";
    expect(codeOf(await changeWhileWaiting(archive, () => sendCreate()))).toBe('PROJECT_ARCHIVED');
  });
});

describe('numbers and order', () => {
  const listNumbers = async (statusId = 'SIS not_started') => {
    const rows = await database
      .select({ number: issues.number })
      .from(issues)
      .where(eq(issues.statusId, statusId))
      .orderBy(asc(issues.position));
    return rows.map(({ number }) => number);
  };

  test('each project counts for itself, and new issues go to the top of their status', async () => {
    await addProject('ZEUS');
    await sendCreate();
    await sendCreate({ status: 'SIS active' });
    await sendCreate();
    expect((await sendCreate({ project: 'ZEUS' })).data?.createIssue['id']).toBe('ZEUS-1');
    await sendCreate({ status: 'SIS active' });
    expect(await listNumbers()).toEqual([3, 1]);
    expect(await listNumbers('SIS active')).toEqual([4, 2]);
  });

  test('twenty created at the same moment get twenty numbers, in a clear order', async () => {
    const created = await Promise.all(Array.from({ length: 20 }, () => sendCreate()));
    expect(new Set(created.map(({ data }) => data?.createIssue['id'])).size).toBe(20);
    expect(await listNumbers()).toEqual(Array.from({ length: 20 }, (_, index) => 20 - index));
    const rows = await database.select({ position: issues.position }).from(issues);
    expect(new Set(rows.map(({ position }) => position)).size).toBe(20);
  });

  test('the number of a deleted issue is never used again', async () => {
    await sendCreate();
    await sendCreate();
    await database.delete(issues).where(eq(issues.number, 2));
    expect((await sendCreate()).data?.createIssue['id']).toBe('SIS-3');
  });

  test("the database refuses a status of another project", async () => {
    await addProject('ZEUS');
    await sendCreate();
    await expect(database.update(issues).set({ statusId: 'ZEUS active' })).rejects.toMatchObject({
      cause: { constraint: 'issue_project_id_status_id_status_project_id_id_fk' },
    });
  });
});

describe('reading issues', () => {
  test('finds one by its ID, in capitals or not', async () => {
    await sendCreate();
    expect((await sendFind('sis-1')).data?.issue['id']).toBe('SIS-1');
  });

  test.each(['SIS-2', 'ZEUS-1', 'SIS', '', 'SIS-1\0', 'SIS-99999999999'])(
    'finds nothing with the ID %j',
    async (id) => {
      await sendCreate();
      expect(codeOf(await sendFind(id))).toBe('NOT_FOUND');
    },
  );

  test('keeps the issues of an account that no longer exists', async () => {
    await database.insert(accounts).values({
      id: 'zeus',
      name: 'Zeus',
      email: 'zeus@example.com',
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await sendCreate({ assignee: 'zeus@example.com' });
    await database.update(issues).set({ createdBy: 'zeus' });
    await database.delete(accounts).where(eq(accounts.id, 'zeus'));
    expect((await sendFind('SIS-1')).data?.issue).toMatchObject({ assignee: null, createdBy: null });
  });

  test('loads the assignee and the creator with one query', async () => {
    await sendCreate({ assignee: ADA.email });
    const countQueries = async (fields: string) => {
      const spy = vi.spyOn(database.$client, 'query');
      const { data } = await send(`{ issue(id: "SIS-1") { ${fields} } }`);
      const queries = spy.mock.calls.length;
      spy.mockRestore();
      expect(data?.issue).toMatchObject({ createdBy: { email: ADA.email } });
      return queries;
    };
    const one = await countQueries('createdBy { email }');
    expect(await countQueries('createdBy { email } assignee { email }')).toBe(one);
  });

  test('nobody reads or creates one while signed out', async () => {
    await sendCreate();
    expect(codeOf(await sendFind('SIS-1', {}))).toBe('NOT_SIGNED_IN');
    expect(codeOf(await sendCreate({}, {}))).toBe('NOT_SIGNED_IN');
    // The features themselves refuse too, for the other APIs.
    const refusal = { code: 'NOT_SIGNED_IN' };
    const issue = { project: 'SIS', title: 'Push' };
    await expect(findIssue(database, undefined, 'SIS-1')).rejects.toMatchObject(refusal);
    await expect(createIssue(database, undefined, issue)).rejects.toMatchObject(refusal);
    const lock = database.transaction((transaction) => lockProject(transaction, undefined, 'not a prefix'));
    await expect(lock).rejects.toMatchObject(refusal);
    await expect(countOpenIssues(database, undefined, ['SIS'])).rejects.toMatchObject(refusal);
  });
});

describe('the number of open issues', () => {
  const sendCounts = async () => {
    const spy = vi.spyOn(database.$client, 'query');
    const { data } = await send('{ projects { prefix openIssueCount } }');
    const queries = spy.mock.calls.length;
    spy.mockRestore();
    return { queries, counts: data?.projects.map((project) => project.openIssueCount) };
  };

  test('counts those that are not started or active, for all projects at once', async () => {
    const empty = await sendCounts();
    expect(empty.counts).toEqual([0]);
    for (const category of CATEGORIES) await sendCreate({ status: `SIS ${category}` });
    await sendCreate();
    // Named so that they come before and after it.
    for (const prefix of ['AA', 'ZZ']) await addProject(prefix);
    await sendCreate({ project: 'ZZ' });
    expect(await sendCounts()).toEqual({ queries: empty.queries, counts: [0, 3, 1] });
  });
});
