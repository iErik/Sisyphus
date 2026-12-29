import { isIssuePrefix } from '@sisyphus/shared';
import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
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
    }
  }
`);

export type Project = ProjectsQuery['projects'][number];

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
