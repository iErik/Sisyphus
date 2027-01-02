import { STATUS_LIMITS } from '@sisyphus/shared';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Status, StatusCategory, StatusColor } from '../projects/projects-schema.ts';
import { addStatus, changeStatus, deleteStatus, moveStatus } from './status-settings.ts';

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
  moveStatus: t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Moves a status within its category. `below` is the status to land directly under; leave it out to go first in the category (just after Backlog for Not started). ' +
      "Only for admins. Backlog can't be moved, and nothing can be placed before it. Fails with `BACKLOG_IMMOVABLE` for Backlog, with `INVALID_INPUT` if `below` is the status itself or in another category, " +
      'with `PLACE_GONE` if `below` is no longer there, and with `NOT_FOUND` or `PROJECT_ARCHIVED`.',
    type: Status,
    args: {
      id: t.arg.id({ required: true }),
      below: t.arg.id({ description: 'The ID of the status to land directly under. Without it, it goes first in its category.' }),
    },
    resolve: (_, { id, below }, { database, account }) => moveStatus(database, account, id, { below }),
  }),
  deleteStatus: t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Deletes a status. If it has issues, say what to do with them: move them to another status with `moveTo`, or delete them too with `expectedIssues`, which must be exactly how many the status has. ' +
      'Only for admins. Fails with `BACKLOG_UNDELETABLE` for Backlog, with `STATUS_ISSUES_CHANGED` if the issues changed or a status with issues has neither choice, ' +
      'with `STATUS_UNKNOWN` if `moveTo` is not a status of the project, with `INVALID_INPUT` if both choices are given or `moveTo` is the status itself, and with `NOT_FOUND` or `PROJECT_ARCHIVED`.',
    type: Status,
    args: {
      id: t.arg.id({ required: true }),
      moveTo: t.arg.id({
        description: "The ID of the status that takes its issues. Can't be combined with `expectedIssues`.",
      }),
      expectedIssues: t.arg.int({
        description: 'How many issues the admin was told the status has, to delete them along with it.',
      }),
    },
    resolve: (_, { id, ...choices }, { database, account }) => deleteStatus(database, account, id, choices),
  }),
}));
