import { isIssuePrefix } from '@sisyphus/shared';
import { useQuery } from '@tanstack/react-query';
import type { IssueQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import { RequestError, useApi } from './api.ts';
import type { StatusWithIssues } from './issues.ts';
import { PROJECTS_KEY } from './projects.ts';

const OneIssue = graphql(`
  query Issue($id: ID!) {
    issue(id: $id) {
      id
      title
      description
      priority
      assignee {
        name
        email
      }
      status {
        id
        name
        color
        category
      }
    }
  }
`);

export type Issue = IssueQuery['issue'];
/** An issue without its description while only the list or the board knows it. */
export type KnownIssue = Omit<Issue, 'description'> & Partial<Issue>;

/** Where one issue's full details live in the cache. */
export const issueKeyFor = (prefix: string, id: string) => [...PROJECTS_KEY, prefix, 'issue', id];

/** The parts of an issue's ID, in capitals, or nothing if no issue can have it. */
export function readIssueId(text: string) {
  const [, prefix = '', number = ''] = /^([^-]+)-([1-9]\d{0,8})$/.exec(text) ?? [];
  if (!isIssuePrefix(prefix)) return undefined;
  return { prefix: prefix.toUpperCase(), id: `${prefix.toUpperCase()}-${number}` };
}

/** One issue with everything about it, if there's an ID. Fails with `NOT_FOUND` if no issue has it. */
export function useIssue(prefix: string, id = '') {
  const api = useApi();
  return useQuery({
    queryKey: issueKeyFor(prefix, id),
    enabled: id !== '',
    queryFn: async ({ signal }) => {
      // The server would say the same, but it may be unreachable.
      if (!readIssueId(id)) throw new RequestError('refused', 'No issue can have this ID.', { code: 'NOT_FOUND' });
      return (await api.query(OneIssue, { id }, signal)).issue;
    },
  });
}

/** What the list or the board knows already about an issue. */
export function findListed(statuses: StatusWithIssues[], id?: string): KnownIssue | undefined {
  const known = statuses.flatMap((status) => status.issues.issues.map((issue) => ({ ...issue, status })));
  return known.find((issue) => issue.id === id);
}
