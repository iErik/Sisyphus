import type { Mock } from 'vitest';
import type { Project } from '../utils/projects.ts';
import { partOf, type FakeStatus } from './issues.ts';
import { readQuery } from './open-app.tsx';

const NOT_FOUND = { errors: [{ message: 'No such project.', extensions: { code: 'NOT_FOUND' } }] };

/** Answers what the app asks about projects, as a server with these. They all have the same statuses, and can be restored. */
export function answerProjects(fetchMock: Mock<typeof fetch>, projects: Project[], statuses: FakeStatus[] = []) {
  fetchMock.mockImplementation((_, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'Projects') return Promise.resolve(Response.json({ data: { projects } }));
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
}
