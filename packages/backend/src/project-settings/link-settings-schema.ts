import { PROJECT_LINK_LIMITS } from '@sisyphus/shared';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { ProjectLink } from '../projects/projects-schema.ts';
import { addProjectLink, changeProjectLink, moveProjectLink, removeProjectLink } from './link-settings.ts';

const URL_DESC = `A web address of up to ${PROJECT_LINK_LIMITS.url.max.toString()} characters. Adds \`https://\` when the scheme is missing.`;
const NAME_DESC = `Up to ${PROJECT_LINK_LIMITS.name.max.toString()} characters, on one line. An empty one removes it.`;

builder.mutationFields((t) => ({
  addProjectLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: `Adds a link to the end of a project's list. Only for admins. Fails with \`TOO_MANY_LINKS\` at ${PROJECT_LINK_LIMITS.perProject.toString()} or \`PROJECT_ARCHIVED\`.`,
    type: ProjectLink,
    args: { projectId: t.arg.id({ required: true }), url: t.arg.string({ required: true, description: URL_DESC }), name: t.arg.string({ description: NAME_DESC }) },
    resolve: (_, { projectId, ...details }, { database, account }) => addProjectLink(database, account, projectId, details),
  }),
  changeProjectLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Changes the address or name of a project link. Only for admins. Fails with `NOT_FOUND` or `PROJECT_ARCHIVED`.',
    type: ProjectLink,
    args: { id: t.arg.id({ required: true }), url: t.arg.string({ description: URL_DESC }), name: t.arg.string({ description: NAME_DESC }) },
    resolve: (_, { id, ...changes }, { database, account }) => changeProjectLink(database, account, id, changes),
  }),
  removeProjectLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Removes a link from its project. Only for admins. Fails with `NOT_FOUND` or `PROJECT_ARCHIVED`.',
    type: ProjectLink,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, { id }, { database, account }) => removeProjectLink(database, account, id),
  }),
  moveProjectLink: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Moves a link within its project’s list. Only for admins. Fails with `PLACE_GONE` if the link in `below` was removed, and with `PROJECT_ARCHIVED` in an archived project.',
    type: ProjectLink,
    args: {
      id: t.arg.id({ required: true }),
      below: t.arg.id({ description: 'The link to land directly under. The top of the list if left out.' }),
    },
    resolve: (_, { id, ...place }, { database, account }) => moveProjectLink(database, account, id, place),
  }),
}));
