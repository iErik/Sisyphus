import { isIssuePrefix } from '@sisyphus/shared';
import { notifyManager, queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import type { ProjectSettingsQuery, ProjectsQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi, type Api } from './api.ts';
import { writeProjectSnapshot } from './project-snapshot-write.ts';

// What the app shows of a project everywhere. Every query of a project uses it by its name.
graphql(`
  fragment ProjectFields on Project {
    id
    name
    color
    prefix
    archivedAt
    openIssueCount
    links {
      id
      name
      url
    }
  }
`);

const Projects = graphql(`
  query Projects {
    projects(includeArchived: true) {
      ...ProjectFields
    }
  }
`);

const OneProject = graphql(`
  query Project($prefix: String!) {
    project(prefix: $prefix) {
      ...ProjectFields
    }
  }
`);

export type Project = ProjectsQuery['projects'][number];
export type ProjectLink = Project['links'][number];

/** The colors of the icons, in the order to choose from. */
export const PROJECT_COLORS = ['ORANGE', 'BLUE', 'GREEN', 'PURPLE', 'PINK', 'GRAY'] as const satisfies Project['color'][];

/** What people call a color. */
export const nameColor = (color: Project['color']) => color.charAt(0) + color.slice(1).toLowerCase();

/** What everything about projects in the cache starts with, followed by a prefix for a single one. */
export const PROJECTS_KEY = ['projects'];

/** Every project by name, also the archived ones, so that archiving and restoring show everywhere at once. */
export function projectsQuery(api: Api) {
  return queryOptions({
    queryKey: PROJECTS_KEY,
    queryFn: async ({ signal }) => (await api.query(Projects, {}, signal)).projects,
  });
}

/** Tells the projects that people work on from the archived ones. */
export const splitProjects = (projects: Project[] = []) => ({
  active: projects.filter(({ archivedAt }) => !archivedAt),
  archived: projects.filter(({ archivedAt }) => archivedAt),
});

/** The project with this prefix, also if it's archived. Fails with `NOT_FOUND` if there is none. */
export function useProject(prefix: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...PROJECTS_KEY, prefix],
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
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  queryClient.setQueryData<Project[]>(
    PROJECTS_KEY,
    (old) => old && sortByName([...old, project]),
  );
  // Someone may have opened its address before it existed.
  queryClient.setQueryData<Project>([...PROJECTS_KEY, project.prefix], project);
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}

const sortByName = (projects: Project[]) => projects.sort((one, other) => one.name.localeCompare(other.name));

// Whatever changes a project asks for all of this, because `updateProject` replaces what the page knows.
graphql(`
  fragment ProjectSettingsFields on Project {
    ...ProjectFields
    description
    hasIssues
    statuses {
      ...StatusFields
    }
  }
`);

const ProjectSettings = graphql(`
  query ProjectSettings($prefix: String!) {
    project(prefix: $prefix) {
      ...ProjectSettingsFields
    }
  }
`);

export type ProjectSettings = ProjectSettingsQuery['project'];

/** What the settings page shows. Asked anew for every visit, because issues lock the prefix. */
export function projectSettingsQuery(api: Api, prefix: string) {
  return queryOptions({
    queryKey: [...PROJECTS_KEY, prefix, 'settings'],
    queryFn: async ({ client, signal }) => {
      requirePossible(prefix);
      const { project } = await api.query(ProjectSettings, { prefix }, signal);
      // The rest of the page needs the project too, and its own request may have failed.
      client.setQueryData<Project>([...PROJECTS_KEY, prefix], (old) => old ?? project);
      return project;
    },
    gcTime: 0,
  });
}

/**
 * Shows new settings everywhere, also that a project was archived or restored. If the prefix changed,
 * also through someone else, it leaves the pages with the old one.
 */
export async function updateProject(
  queryClient: QueryClient,
  router: AnyRouter,
  oldPrefix: string,
  project: ProjectSettings,
): Promise<void> {
  await queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  // Together, so that no part of the page is ahead of another.
  writeProjectSnapshot(queryClient, () => {
    notifyManager.batch(() => {
      queryClient.setQueryData<Project[]>(
        PROJECTS_KEY,
        (old) => old && sortByName([...old.filter(({ id }) => id !== project.id), project]),
      );
      queryClient.setQueryData<Project>([...PROJECTS_KEY, project.prefix], project);
      queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, project.prefix, 'settings'], project);
    });
  });
  if (project.prefix !== oldPrefix) {
    const { href } = router.state.location;
    // Someone may have gone to another project meanwhile.
    if (isInProject(href, oldPrefix)) {
      await router.navigate({ href: inProject(href, project.prefix), replace: true });
    }
    queryClient.removeQueries({ queryKey: [...PROJECTS_KEY, oldPrefix] });
  }
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}

/** Shows a project's new links everywhere at once, in settings and in the project menu. */
export function updateProjectLinks(queryClient: QueryClient, project: Pick<Project, 'id' | 'prefix'>, change: (links: ProjectLink[]) => ProjectLink[], invalidate = true): void {
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  const apply = <T extends Pick<Project, 'links'>>(old: T | undefined) => old && { ...old, links: change(old.links) };
  notifyManager.batch(() => {
    queryClient.setQueryData<Project[]>(PROJECTS_KEY, (old) => old?.map((one) => (one.id === project.id ? { ...one, links: change(one.links) } : one)));
    queryClient.setQueryData<Project>([...PROJECTS_KEY, project.prefix], apply);
    queryClient.setQueryData<ProjectSettings>([...PROJECTS_KEY, project.prefix, 'settings'], apply);
  });
  if (invalidate) void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}
