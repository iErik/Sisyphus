import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Project, ProjectColor } from '../projects/projects-schema.ts';
import { archiveProject, changeProject, findProjectsWithIssues, restoreProject } from './project-settings.ts';

builder.objectField(Project, 'hasIssues', (t) =>
  t.loadable({
    description: 'Whether it has any issues, also done and canceled ones. While it does, its prefix is locked.',
    type: 'Boolean',
    load: (ids: string[], { database, account }) => findProjectsWithIssues(database, account, ids),
    resolve: ({ id }) => id,
  }),
);

builder.mutationField('changeProject', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Changes a project, and saves either everything or nothing. Whatever is left out stays as it is. Only for admins. Fails with `PREFIX_LOCKED` if the project has issues, with `PREFIX_IN_USE` if another project has the prefix, also an archived one, and with `PROJECT_ARCHIVED` if this one is archived.',
    type: Project,
    args: {
      id: t.arg.id({ required: true, description: "The project's `id`, which stays the same when its prefix changes." }),
      name: t.arg.string(),
      description: t.arg.string({ description: 'Plain text. An empty one removes it.' }),
      color: t.arg({ type: ProjectColor }),
      prefix: t.arg.string({ description: 'Needs a project without issues.' }),
    },
    resolve: (_, { id, ...changes }, { database, account }) => changeProject(database, account, id, changes),
  }),
);

builder.mutationFields((t) => ({
  archiveProject: t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Archives a project: everyone can still read its issues, but nobody can change them or its settings. Does nothing if it is archived already. Only for admins.',
    type: Project,
    args: { id: t.arg.id({ required: true, description: "The project's `id`, not its prefix." }) },
    resolve: (_, { id }, { database, account }) => archiveProject(database, account, id),
  }),
  restoreProject: t.field({
    extensions: FOR_ACCOUNTS,
    description: 'Makes an archived project a normal one again. Does nothing if it is one already. Only for admins.',
    type: Project,
    args: { id: t.arg.id({ required: true, description: "The project's `id`, not its prefix." }) },
    resolve: (_, { id }, { database, account }) => restoreProject(database, account, id),
  }),
}));
