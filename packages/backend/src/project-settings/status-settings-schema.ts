import { STATUS_LIMITS } from '@sisyphus/shared';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Status, StatusCategory, StatusColor } from '../projects/projects-schema.ts';
import { addStatus, changeStatus } from './status-settings.ts';

const NAME = `Up to ${STATUS_LIMITS.name.max.toString()} characters, on one line. No other status of the project may have it, in capitals or not.`;

builder.mutationFields((t) => ({
  addStatus: t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Adds a status to a project, as the last one of its category. Only for admins. Fails with `STATUS_NAME_IN_USE` if another status has the name, ' +
      `with \`TOO_MANY_STATUSES\` if the project has ${STATUS_LIMITS.perProject.toString()}, and with \`PROJECT_ARCHIVED\` if it is archived.`,
    type: Status,
    args: {
      projectId: t.arg.id({ required: true, description: "The project's `id`, not its prefix." }),
      category: t.arg({ type: StatusCategory, required: true, description: "It can't change later." }),
      name: t.arg.string({ required: true, description: NAME }),
      color: t.arg({ type: StatusColor, description: 'Depends on the category if it is left out.' }),
    },
    resolve: (_, { projectId, ...details }, { database, account }) => addStatus(database, account, projectId, details),
  }),
  changeStatus: t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Changes the name or the color of a status, also of Backlog. Whatever is left out stays as it is. Only for admins. Fails with `STATUS_NAME_IN_USE` if another status of the project has the name, and with `PROJECT_ARCHIVED` if the project is archived.',
    type: Status,
    args: {
      id: t.arg.id({ required: true }),
      name: t.arg.string({ description: NAME }),
      color: t.arg({ type: StatusColor }),
    },
    resolve: (_, { id, ...changes }, { database, account }) => changeStatus(database, account, id, changes),
  }),
}));
