import type { Mock } from 'vitest';
import type { Project } from '../utils/projects.ts';
import { partOf, type FakeStatus } from './issues.ts';
import { readQuery } from './open-app.tsx';

const NOT_FOUND = { errors: [{ message: 'No such project.', extensions: { code: 'NOT_FOUND' } }] };

/** Answers what the app asks about projects, as a server with these. They all have the same statuses. */
export function answerProjects(fetchMock: Mock<typeof fetch>, projects: Project[], statuses: FakeStatus[] = []) {
  fetchMock.mockImplementation((_, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'Projects') return Promise.resolve(Response.json({ data: { projects } }));
    const project = projects.find(({ prefix }) => prefix === (variables as Partial<Project>).prefix);
    const answer = project && { ...project, statuses: statuses.map((status) => partOf(status)) };
    return Promise.resolve(Response.json(answer ? { data: { project: answer } } : NOT_FOUND));
  });
}
