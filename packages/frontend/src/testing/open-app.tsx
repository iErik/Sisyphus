import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, vi, type Mock } from 'vitest';
import { App } from '../App.tsx';
import type { Project } from '../utils/projects.ts';
import type { Account } from '../utils/session.ts';
import type { ServerInfo } from '../utils/server-info.ts';
import type { Setup } from '../utils/setup.ts';

export function project(name: string, prefix: string): Project {
  const color = 'BLUE';
  return { id: prefix, name, color, prefix, archivedAt: null, openIssueCount: 0, links: [] };
}

/** One that was archived. */
export const archivedProject = (name: string, prefix: string): Project => ({
  ...project(name, prefix),
  archivedAt: '2027-01-31T12:00:00.000Z',
});

/** What the server answers when the start page asks for the projects, with one that has this name. */
export const projectsAnswer = (name: string) => ({ data: { projects: [project(name, 'BLDR')] } });
export const PROJECTS = projectsAnswer('Boulder');

export const ADA: Account = { id: '1', name: 'Ada', email: 'ada@example.com', role: 'admin' };

interface MockServer {
  setup: Setup;
  account: Account | null;
  /** Its version and source code. When missing, the server fails to say. */
  info?: ServerInfo | undefined;
}

const INFO: ServerInfo = { version: '1.2.3', sourceUrl: 'https://git.example.com/fork' };

/** What the server answers when the app asks where to start. A test can change it at any time. */
export const server: MockServer = { setup: { needed: false }, account: ADA, info: INFO };

/**
 * Replaces the network in every test of the file that calls this. Each test starts with this server,
 * which answers by itself, so that the test only answers the requests it's about. It always knows its
 * version at first. A test can take that away with `server.info`.
 */
export function mockFetch({ setup, account }: Omit<MockServer, 'info'> = server) {
  const fetchMock = vi.fn<typeof fetch>();
  beforeEach(() => {
    Object.assign(server, { setup, account, info: INFO });
    vi.stubGlobal('fetch', (url: URL, init?: RequestInit) => {
      if (init?.method !== 'POST') {
        if (url.pathname === '/auth/setup') return Promise.resolve(Response.json(server.setup));
        if (url.pathname === '/auth/session') {
          return Promise.resolve(Response.json({ account: server.account }));
        }
      }
      if (url.pathname === '/graphql' && readQuery(init).name === 'ServerInfo') {
        const failed = errorResponse(500, 'INTERNAL_SERVER_ERROR', 'Something went wrong on the server');
        return Promise.resolve(server.info ? Response.json({ data: { server: server.info } }) : failed);
      }
      return fetchMock(url, init);
    });
    // The router scrolls to the top on every page, which jsdom can't do.
    vi.stubGlobal('scrollTo', vi.fn());
  });
  afterEach(() => {
    cleanup();
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });
  return fetchMock;
}

/** The name and variables of the query that a request sends. */
export function readQuery(init?: RequestInit) {
  const { query, variables } = JSON.parse(init?.body as string) as { query: string; variables: object };
  return { name: /(query|mutation) (\w+)/.exec(query)?.[2] ?? '', variables };
}

/** What the server answers when it refuses a request, or fails. */
export const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: { code, message } }, { status });

/** A refused GraphQL request, as a test's fake server answers it. */
export const refusal = (code: string, message = 'Refused') => ({ errors: [{ message, extensions: { code } }] });

/** Answers each MoreIssues query with the next answer, letting other queries through. */
export function answerMoreIssues(fetchMock: Mock<typeof fetch>, answers: (object | Promise<object>)[]) {
  const answerRest = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url, init) => readQuery(init).name === 'MoreIssues' ? Response.json(await answers.shift()) : ((await answerRest?.(url, init)) ?? Response.error()));
}

export function openApp(path = '/', serverAddress = 'https://sisyphus.example.com') {
  window.history.replaceState(null, '', path);
  render(<App serverAddress={serverAddress} />);
}
