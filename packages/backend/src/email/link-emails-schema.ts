import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Invite } from '../invites/invites-schema.ts';
import { ResetLink } from '../reset-links/reset-links-schema.ts';
import * as feature from './link-emails.ts';

const TOKEN = 'What follows the # in the link.';

builder.queryField('canEmailLinks', (t) =>
  t.boolean({
    extensions: FOR_ACCOUNTS,
    description: 'Whether this server can send email. Only for admins.',
    resolve: (_, __, { mailer, account }) => feature.canEmailLinks(mailer, account),
  }),
);

builder.mutationFields((t) => ({
  emailInvite: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Emails the link of an open invite, once. Only for admins.',
    type: Invite,
    args: {
      token: t.arg.string({ required: true, description: TOKEN }),
      email: t.arg.string({ required: true, description: 'Who gets it. Sisyphus does not store this.' }),
    },
    resolve: (_, args, context) => feature.emailInvite(context, context.account, args),
  }),
  emailResetLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Emails an open reset link to the address of its account, once. Only for admins.',
    type: ResetLink,
    args: { token: t.arg.string({ required: true, description: TOKEN }) },
    resolve: (_, { token }, context) => feature.emailResetLink(context, context.account, token),
  }),
}));
