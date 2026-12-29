import { isIssuePrefix } from '@sisyphus/shared';
import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ProjectsQuery } from '../graphql/graphql.ts';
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

/** What everything about projects in the cache starts with, followed by a prefix for a single one. */
export const PROJECTS_KEY = ['projects'];

/** The projects that aren't archived, by name. */
export function projectsQuery(api: Api) {
  return queryOptions({
    queryKey: PROJECTS_KEY,
    queryFn: async ({ signal }) => (await api.query(Projects, {}, signal)).projects,
  });
}

/** The project with this prefix, also if it's archived. Fails with `NOT_FOUND` if there is none. */
export function useProject(prefix: string) {
  const api = useApi();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: [...PROJECTS_KEY, prefix],
    queryFn: async ({ signal }) => {
      // The server would say the same, but it may be unreachable.
      if (!isIssuePrefix(prefix)) {
        throw new RequestError('refused', 'No project can have this prefix.', { code: 'NOT_FOUND' });
      }
      return (await api.query(OneProject, { prefix }, signal)).project;
    },
    // What the list knows already, so that switching projects shows the next one at once.
    placeholderData: queryClient
      .getQueryData(projectsQuery(api).queryKey)
      ?.find((project) => project.prefix === prefix),
  });
}

/** Puts a new project on the list right away, so that its page opens at once, and refreshes the rest. */
export function listProject(queryClient: QueryClient, project: Project): void {
  // An answer that is still on its way may not have the new project.
  void queryClient.cancelQueries({ queryKey: PROJECTS_KEY });
  queryClient.setQueryData<Project[]>(
    PROJECTS_KEY,
    (old) => old && [...old, project].sort((one, other) => one.name.localeCompare(other.name)),
  );
  // Someone may have opened its address before it existed.
  queryClient.setQueryData<Project>([...PROJECTS_KEY, project.prefix], project);
  void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
}
