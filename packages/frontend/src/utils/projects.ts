import { isIssuePrefix } from '@sisyphus/shared';
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ProjectSettingsQuery, ProjectsQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi, type Api } from './api.ts';

const Projects = graphql(`
  query Projects {
    projects {
      id
      name
      color
      prefix
      openIssueCount
    }
  }
`);

const OneProject = graphql(`
  query Project($prefix: String!) {
    project(prefix: $prefix) {
      id
      name
      color
      prefix
      openIssueCount
    }
  }
`);

export type Project = ProjectsQuery['projects'][number];

/** The colors of the icons, in the order to choose from. */
export const PROJECT_COLORS = ['ORANGE', 'BLUE', 'GREEN', 'PURPLE', 'PINK', 'GRAY'] as const satisfies Project['color'][];

/** What people call a color. */
export const nameColor = (color: Project['color']) => color.charAt(0) + color.slice(1).toLowerCase();

const KEY = ['projects'];

/** The projects that aren't archived, by name. */
export function projectsQuery(api: Api) {
  return queryOptions({
    queryKey: KEY,
    queryFn: async ({ signal }) => (await api.query(Projects, {}, signal)).projects,
  });
}

/** The project with this prefix, also if it's archived. Fails with `NOT_FOUND` if there is none. */
export function useProject(prefix: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...KEY, prefix],
    queryFn: async ({ signal }) => {
      requirePossible(prefix);
      return (await api.query(OneProject, { prefix }, signal)).project;
    },
    // What the list knows already, so that switching projects shows the next one at once.
    placeholderData: queryClient
      .getQueryData(projectsQuery(api).queryKey)
      ?.find((project) => project.prefix === prefix),
  });
}

const PROJECT_START = /^\/projects\/([^/?#]+)/;

/** Whether an address leads to a page of this project. */
export const isInProject = (href: string, prefix: string) => PROJECT_START.exec(href)?.[1] === prefix;

/** The same address, in the project with another prefix. */
export const inProject = (href: string, prefix: string) => href.replace(PROJECT_START, `/projects/${prefix}`);

/** The server would say the same, but it may be unreachable. */
function requirePossible(prefix: string): void {
  if (isIssuePrefix(prefix)) return;
  throw new RequestError('refused', 'No project can have this prefix.', { code: 'NOT_FOUND' });
}

/** Puts a new project on the list right away, so that its page opens at once, and refreshes the rest. */
export function listProject(queryClient: QueryClient, project: Project): void {
  // An answer that is still on its way may not have the new project.
  void queryClient.cancelQueries({ queryKey: KEY });
  queryClient.setQueryData<Project[]>(
    KEY,
    (old) => old && sortByName([...old, project]),
  );
  // Someone may have opened its address before it existed.
  queryClient.setQueryData<Project>([...KEY, project.prefix], project);
  void queryClient.invalidateQueries({ queryKey: KEY });
}

const sortByName = (projects: Project[]) => projects.sort((one, other) => one.name.localeCompare(other.name));

const ProjectSettings = graphql(`
  query ProjectSettings($prefix: String!) {
    project(prefix: $prefix) {
      id
      name
      color
      prefix
      openIssueCount
      hasIssues
    }
  }
`);

export type ProjectSettings = ProjectSettingsQuery['project'];

/** What the settings page shows. Asked anew for every visit, because issues lock the prefix. */
export function projectSettingsQuery(api: Api, prefix: string) {
  return queryOptions({
    queryKey: [...KEY, prefix, 'settings'],
    queryFn: async ({ signal }) => {
      requirePossible(prefix);
      return (await api.query(ProjectSettings, { prefix }, signal)).project;
    },
    gcTime: 0,
  });
}

/** Shows new settings everywhere. `movePage` has to leave the pages with the old prefix, if it changed. */
export async function updateProject(
  queryClient: QueryClient,
  oldPrefix: string,
  project: ProjectSettings,
  movePage: () => Promise<void>,
): Promise<void> {
  await queryClient.cancelQueries({ queryKey: KEY });
  queryClient.setQueryData<Project[]>(
    KEY,
    (old) => old && sortByName(old.map((one) => (one.id === project.id ? project : one))),
  );
  queryClient.setQueryData<Project>([...KEY, project.prefix], project);
  queryClient.setQueryData<ProjectSettings>([...KEY, project.prefix, 'settings'], project);
  if (project.prefix !== oldPrefix) {
    await movePage();
    queryClient.removeQueries({ queryKey: [...KEY, oldPrefix] });
  }
  void queryClient.invalidateQueries({ queryKey: KEY });
}
