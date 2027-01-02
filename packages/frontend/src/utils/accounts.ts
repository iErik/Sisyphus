import { queryOptions } from '@tanstack/react-query';
import type { AccountsQuery } from '../graphql/graphql.ts';
import { graphql } from '../graphql/index.ts';
import type { Api } from './api.ts';

/** Marks the list of everyone with an account. */
export const ACCOUNTS_KEY = ['accounts'];

const Accounts = graphql(`
  query Accounts {
    accounts {
      name
      email
      role
    }
  }
`);

/** One account, as the list of everyone shows it. */
export type Person = AccountsQuery['accounts'][number];

/** Everyone with an account, ordered by name. Shared by the members page and the assignee picker. */
export function accountsQuery(api: Api) {
  return queryOptions({
    queryKey: ACCOUNTS_KEY,
    queryFn: ({ signal }) => api.query(Accounts, {}, signal),
  });
}
