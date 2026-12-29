import type { Mock } from 'vitest';
import type { Project } from '../utils/projects.ts';
import { readQuery } from './open-app.tsx';

const NOT_FOUND = { errors: [{ message: 'No such project.', extensions: { code: 'NOT_FOUND' } }] };

/** Answers what the app asks about projects, as a server with these. */
export function answerProjects(fetchMock: Mock<typeof fetch>, projects: Project[]) {
  fetchMock.mockImplementation((_, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'Projects') return Promise.resolve(Response.json({ data: { projects } }));
    const project = projects.find(({ prefix }) => prefix === (variables as Partial<Project>).prefix);
    return Promise.resolve(Response.json(project ? { data: { project } } : NOT_FOUND));
  });
}
