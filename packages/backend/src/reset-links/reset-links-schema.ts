import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import * as feature from './reset-links.ts';

export const ResetLink = builder.objectRef<feature.ResetLink>('ResetLink').implement({
  description: 'Lets one person set a new password.',
  fields: (t) => ({
    id: t.exposeID('id'),
    email: t.exposeString('email', { description: 'The email of the account it is for.' }),
    expiresAt: t.expose('expiresAt', { type: 'DateTime' }),
  }),
});

const CreatedResetLink = builder.objectRef<feature.CreatedResetLink>('CreatedResetLink').implement({
  description: 'A new reset link with its address.',
  fields: (t) => ({
    resetLink: t.expose('resetLink', { type: ResetLink }),
    link: t.exposeString('link', { description: 'Shown only this once, because it is not stored.' }),
  }),
});

builder.queryField('resetLinks', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description: 'The reset links that still work, at most one for each account. Only for admins.',
    type: [ResetLink],
    resolve: (_, __, { database, account }) => feature.listOpenResetLinks(database, account),
  }),
);

builder.mutationFields((t) => ({
  createResetLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Creates a reset link for 24 hours, and cancels earlier ones. Only for admins.',
    type: CreatedResetLink,
    args: { email: t.arg.string({ required: true, description: 'The email of the account.' }) },
    resolve: (_, { email }, { database, publicUrl, account }) =>
      feature.createResetLink(database, publicUrl, account, email),
  }),
  revokeResetLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Makes a reset link stop working. Only for admins.',
    type: ResetLink,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, { id }, { database, account }) => feature.revokeResetLink(database, account, id),
  }),
}));
