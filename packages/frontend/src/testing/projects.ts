import type { Mock } from 'vitest';
import type { Project } from '../utils/projects.ts';
import { partOf, type FakeStatus } from './issues.ts';
import { ADA, readQuery } from './open-app.tsx';

const NOT_FOUND = { errors: [{ message: 'No such project.', extensions: { code: 'NOT_FOUND' } }] };

interface Person {
  name: string;
  email: string;
  role: 'ADMIN' | 'MEMBER';
}

/** Answers what the app asks about projects, as a server with these. They all have the same statuses, and can be restored. */
export function answerProjects(
  fetchMock: Mock<typeof fetch>,
  projects: Project[],
  statuses: FakeStatus[] = [],
  accounts: Person[] = [{ name: ADA.name, email: ADA.email, role: 'ADMIN' }],
) {
  fetchMock.mockImplementation((_, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'Projects') return Promise.resolve(Response.json({ data: { projects } }));
    if (name === 'Accounts') return Promise.resolve(Response.json({ data: { accounts } }));
    if (name === 'ChangeIssue') return Promise.resolve(Response.json(changeIssue(variables)));
    if (name === 'RestoreProject') {
      const restored = projects.find(({ id }) => id === (variables as Partial<Project>).id);
      if (restored) restored.archivedAt = null;
      return Promise.resolve(Response.json({ data: { project: { ...restored, description: null, hasIssues: false } } }));
    }
    const project = projects.find(({ prefix }) => prefix === (variables as Partial<Project>).prefix);
    const answer = project && { ...project, statuses: statuses.map((status) => partOf(status)) };
    if (name === 'Issue') {
      const { id } = variables as { id: string };
      const all = statuses.flatMap((status) => status.issues.map((one) => ({ description: `About ${one.title}`, descriptionVersion: 1, ...one, status })));
      const issue = all.find((one) => one.id === id);
      return Promise.resolve(Response.json(issue ? { data: { issue } } : NOT_FOUND));
    }
    return Promise.resolve(Response.json(answer ? { data: { project: answer } } : NOT_FOUND));
  });

  function changeIssue(raw: object) {
    const change = raw as { id: string; status?: string; priority?: FakeStatus['issues'][number]['priority']; assignee?: string | null };
    const from = statuses.find((status) => status.issues.some((issue) => issue.id === change.id));
    const issue = from?.issues.find((one) => one.id === change.id);
    if (!from || !issue) return NOT_FOUND;
    let status = from;
    if (change.status !== undefined && change.status !== from.id) {
      const to = statuses.find((one) => one.id === change.status);
      if (!to) return NOT_FOUND;
      from.issues = from.issues.filter((one) => one.id !== change.id);
      to.issues = [issue, ...to.issues];
      status = to;
    }
    if (change.priority !== undefined) issue.priority = change.priority;
    if (change.assignee !== undefined) {
      const account = change.assignee === null ? undefined : accounts.find((one) => one.email === change.assignee);
      issue.assignee = account ? { name: account.name, email: account.email } : null;
    }
    return {
      data: {
        changeIssue: {
          id: issue.id,
          title: issue.title,
          priority: issue.priority,
          canDelete: issue.canDelete,
          assignee: issue.assignee,
          status: { id: status.id, name: status.name, color: status.color, category: status.category },
        },
      },
    };
  }
}
