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
      return Promise.resolve(Response.json({ data: { project: { ...restored, hasIssues: false } } }));
    }
    const project = projects.find(({ prefix }) => prefix === (variables as Partial<Project>).prefix);
    const answer = project && { ...project, statuses: statuses.map((status) => partOf(status)) };
    return Promise.resolve(Response.json(answer ? { data: { project: answer } } : NOT_FOUND));
  });
}
