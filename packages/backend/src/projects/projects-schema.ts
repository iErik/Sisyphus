import { ISSUE_PREFIX_LIMITS } from '@sisyphus/shared';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { createProject } from './create-project.ts';
import * as feature from './projects.ts';
import { suggestPrefix } from './suggest-prefix.ts';

export const ProjectColor = builder.enumType('ProjectColor', {
  description: "The color of a project's icon.",
  values: {
    GRAY: { value: 'gray' },
    BLUE: { value: 'blue' },
    GREEN: { value: 'green' },
    ORANGE: { value: 'orange' },
    PINK: { value: 'pink' },
    PURPLE: { value: 'purple' },
  } as const,
});

export const StatusColor = builder.enumType('StatusColor', {
  description: 'The color of a status. Any status can have any color, so it says nothing about the category.',
  values: {
    GRAY: { value: 'gray' },
    BLUE: { value: 'blue' },
    GREEN: { value: 'green' },
    YELLOW: { value: 'yellow' },
    ORANGE: { value: 'orange' },
    PINK: { value: 'pink' },
    PURPLE: { value: 'purple' },
    RED: { value: 'red' },
  } as const,
});

export const StatusCategory = builder.enumType('StatusCategory', {
  description: 'What a status means, which is comparable across projects.',
  values: {
    NOT_STARTED: { value: 'not_started' },
    ACTIVE: { value: 'active' },
    DONE: { value: 'done' },
    CANCELED: { value: 'canceled' },
  } as const,
});

export const Status = builder.objectRef<feature.Status>('Status').implement({
  description: "A step in a project's workflow.",
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    category: t.expose('category', { type: StatusCategory }),
    color: t.expose('color', { type: StatusColor }),
    isBacklog: t.exposeBoolean('isBacklog', {
      description: 'Whether new issues start here. One status of each project does this, whatever its name.',
    }),
  }),
});

export const ProjectLink = builder.objectRef<feature.ProjectLink>('ProjectLink').implement({
  description: 'A web page tied to a project, shown in its menu.',
  fields: (t) => ({ id: t.exposeID('id'), name: t.exposeString('name', { nullable: true }), url: t.exposeString('url', { description: 'Always starts with `http://` or `https://`.' }) }),
});

export const Project = builder.objectRef<feature.Project>('Project').implement({
  description: 'What issues belong to.',
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    description: t.exposeString('description', { nullable: true, description: 'Plain text.' }),
    color: t.expose('color', { type: ProjectColor }),
    prefix: t.exposeString('prefix', {
      description: 'What the IDs of its issues start with, such as the "SIS" in SIS-12.',
    }),
    archivedAt: t.expose('archivedAt', {
      type: 'DateTime',
      nullable: true,
      description: 'Missing unless the project is archived.',
    }),
    links: t.loadableGroup({
      description: 'In the order of the project menu.',
      type: ProjectLink,
      load: (ids: string[], { database, account }) => feature.listProjectLinks(database, account, ids),
      group: (link) => link.projectId,
      resolve: (project) => project.id,
    }),
    statuses: t.loadableGroup({
      description: 'In the order of the board.',
      type: Status,
      load: (ids: string[], { database, account }) => feature.listStatuses(database, account, ids),
      group: (status) => status.projectId,
      resolve: (project) => project.id,
    }),
  }),
});

builder.queryFields((t) => ({
  projects: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'The projects, ordered by name.',
    type: [Project],
    args: { includeArchived: t.arg.boolean({ defaultValue: false }) },
    resolve: (_, { includeArchived }, { database, account }) =>
      feature.listProjects(database, account, { includeArchived: includeArchived ?? false }),
  }),
  project: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'One project, also when it is archived. Fails with `NOT_FOUND` if there is none.',
    type: Project,
    args: {
      prefix: t.arg.string({ required: true, description: 'In capitals or not.' }),
    },
    resolve: (_, { prefix }, { database, account }) => feature.findProject(database, account, prefix),
  }),
  status: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'One status, such as for loading more of its issues. Fails with `NOT_FOUND` if there is none.',
    type: Status,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, { id }, { database, account }) => feature.findAnyStatus(database, account, id),
  }),
  suggestedPrefix: t.string({
    extensions: FOR_ACCOUNTS,
    description: 'An issue prefix that no project has yet, made from the name of a new one. Only for admins.',
    args: { name: t.arg.string({ required: true }) },
    resolve: (_, { name }, { database, account }) => suggestPrefix(database, account, name),
  }),
}));

builder.mutationField('createProject', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Creates a project with six statuses, from Backlog to Canceled. Only for admins. ' +
      'Fails with `PREFIX_IN_USE` if a project has the prefix, also an archived one.',
    type: Project,
    args: {
      name: t.arg.string({ required: true }),
      description: t.arg.string({ description: 'Plain text.' }),
      color: t.arg({ type: ProjectColor, required: true }),
      prefix: t.arg.string({
        required: true,
        description:
          `${ISSUE_PREFIX_LIMITS.min.toString()} to ${ISSUE_PREFIX_LIMITS.max.toString()} letters or numbers, ` +
          'starting with a letter. Stored in capitals, and needed for the IDs of issues.',
      }),
    },
    resolve: (_, args, { database, account }) => createProject(database, account, args),
  }),
);
