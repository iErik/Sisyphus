import { INVITE_LIMITS } from '@sisyphus/shared';
import { Role } from '../accounts/accounts-schema.ts';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import * as feature from './invites.ts';

const { days } = INVITE_LIMITS;
const NOTE = 'Helps admins tell invites apart.';

export const Invite = builder.objectRef<feature.Invite>('Invite').implement({
  description: 'Lets one person create an account, through a link.',
  fields: (t) => ({
    id: t.exposeID('id'),
    role: t.expose('role', { type: Role, description: 'What the new account may do.' }),
    note: t.exposeString('note', { nullable: true, description: NOTE }),
    expiresAt: t.expose('expiresAt', { type: 'DateTime' }),
  }),
});

const CreatedInvite = builder.objectRef<feature.CreatedInvite>('CreatedInvite').implement({
  description: 'A new invite with its link.',
  fields: (t) => ({
    invite: t.expose('invite', { type: Invite }),
    link: t.exposeString('link', { description: 'Shown only this once, because it is not stored.' }),
  }),
});

builder.queryField('invites', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description: 'The invites that still work, the newest first. Only for admins.',
    type: [Invite],
    resolve: (_, __, { database, account }) => feature.listOpenInvites(database, account),
  }),
);

builder.mutationFields((t) => ({
  createInvite: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Creates an invite. Only for admins.',
    type: CreatedInvite,
    args: {
      role: t.arg({ type: Role, required: true }),
      expiresAt: t.arg({
        type: 'DateTime',
        description: `At most ${days.max.toString()} days away. ${days.default.toString()} days if left out.`,
      }),
      note: t.arg.string({ description: NOTE }),
    },
    resolve: (_, args, { database, publicUrl, account }) =>
      feature.createInvite(database, publicUrl, account, args),
  }),
  revokeInvite: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Makes the link of an open invite stop working. Only for admins.',
    type: Invite,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, { id }, { database, account }) => feature.revokeInvite(database, account, id),
  }),
}));
