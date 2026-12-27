import { Account } from '../accounts/accounts-schema.ts';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import * as feature from './personal-settings.ts';

builder.mutationFields((t) => {
  const currentPassword = t.arg.string({ required: true });
  return {
    changeMyName: t.field({
      extensions: FOR_ACCOUNTS,
      description: 'Changes the name of your own account.',
      type: Account,
      args: { name: t.arg.string({ required: true }) },
      resolve: (_, args, { database, session }) => feature.changeName(database, session, args),
    }),
    changeMyEmail: t.field({
      extensions: FOR_ACCOUNTS,
      description: 'Changes the email you sign in with, and cancels a reset link for your account.',
      type: Account,
      args: { email: t.arg.string({ required: true }), currentPassword },
      resolve: (_, args, { database, authSecret, session }) =>
        feature.changeEmail(database, authSecret, session, args),
    }),
    changeMyPassword: t.field({
      extensions: FOR_ACCOUNTS,
      description:
        'Changes your password, ends your other sessions and cancels a reset link for your account.',
      type: Account,
      args: { newPassword: t.arg.string({ required: true }), currentPassword },
      resolve: (_, args, { database, authSecret, session }) =>
        feature.changePassword(database, authSecret, session, args),
    }),
  };
});
