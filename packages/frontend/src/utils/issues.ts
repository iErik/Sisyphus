import { isIssuePrefix } from '@sisyphus/shared';
import { queryOptions } from '@tanstack/react-query';
import type { ProjectIssuesQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';
import { PROJECTS_KEY } from './projects.ts';

const ProjectIssues = graphql(`
  query ProjectIssues($prefix: String!) {
    project(prefix: $prefix) {
      id
      statuses {
        id
        name
        category
        color
        issueCount
        issues {
          issues {
            id
            title
            priority
            assignee {
              name
              email
            }
          }
        }
      }
    }
  }
`);

type ProjectIssues = ProjectIssuesQuery['project'];
/** A status with its first issues. */
export type StatusWithIssues = ProjectIssues['statuses'][number];
export type ListedIssue = StatusWithIssues['issues']['issues'][number];

/** The statuses of a project in the board's order, with their first issues. */
export function issuesQuery(api: Api, prefix: string) {
  return queryOptions({
    queryKey: [...PROJECTS_KEY, prefix, 'issues'],
    // `useProject` says that there's no such project.
    enabled: isIssuePrefix(prefix),
    queryFn: async ({ signal }) => (await api.query(ProjectIssues, { prefix }, signal)).project,
  });
}

const CATEGORY_ORDER: StatusWithIssues['category'][] = ['ACTIVE', 'NOT_STARTED', 'DONE', 'CANCELED'];

/** The statuses that have issues, in the order of a list. What comes next is above what comes later. */
export function groupsOf(statuses: StatusWithIssues[]): StatusWithIssues[] {
  return CATEGORY_ORDER.flatMap((category) => {
    const found = statuses.filter((status) => status.category === category && status.issueCount > 0);
    // So that To do is above Backlog.
    return category === 'NOT_STARTED' ? found.reverse() : found;
  });
}
