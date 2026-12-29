import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { listAccounts, loadAccounts } from './list-accounts.ts';

export const Role = builder.enumType('Role', {
  description: 'What an account may do.',
  values: { ADMIN: { value: 'admin' }, MEMBER: { value: 'member' } } as const,
});

/** Fields can give an account or its ID. All the IDs in a request are loaded together. */
export const Account = builder.loadableObject('Account', {
  description: "A person's way into the workspace.",
  load: (ids: string[], { database, account }) => loadAccounts(database, account, ids),
  sort: ({ id }) => id,
  fields: (t) => ({
    name: t.exposeString('name'),
    email: t.exposeString('email'),
    role: t.expose('role', { type: Role }),
  }),
});

builder.queryField('accounts', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Everyone with an account, ordered by name.',
    type: [Account],
    resolve: (_, __, { database, account }) => listAccounts(database, account),
  }),
);
