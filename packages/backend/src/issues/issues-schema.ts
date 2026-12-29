import { Account } from '../accounts/accounts-schema.ts';
import { loadAccounts } from '../accounts/list-accounts.ts';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Project, Status } from '../projects/projects-schema.ts';
import { loadProjects, loadStatuses } from '../projects/projects.ts';
import { createIssue } from './create-issue.ts';
import { formatIssueId } from './issue-id.ts';
import { findIssue, type Issue as StoredIssue } from './issues.ts';

export const Priority = builder.enumType('Priority', {
  description: 'How urgent an issue is.',
  values: {
    NONE: { value: 'none' },
    LOW: { value: 'low' },
    MEDIUM: { value: 'medium' },
    HIGH: { value: 'high' },
    URGENT: { value: 'urgent' },
  } as const,
});

export const Issue = builder.objectRef<StoredIssue>('Issue').implement({
  description: 'A piece of work in a project.',
  fields: (t) => ({
    id: t.id({
      description: 'Such as SIS-12. It never changes, and no other issue ever gets it.',
      resolve: ({ prefix, number }) => formatIssueId(prefix, number),
    }),
    title: t.exposeString('title'),
    description: t.exposeString('description', { description: 'Markdown. Empty if there is none.' }),
    priority: t.expose('priority', { type: Priority }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    updatedAt: t.expose('updatedAt', {
      type: 'DateTime',
      description: 'When it last changed. Moving it within its status does not count.',
    }),
    project: t.loadable({
      type: Project,
      load: (ids: string[], { database, account }) => loadProjects(database, account, ids),
      sort: ({ id }) => id,
      resolve: ({ projectId }) => projectId,
    }),
    status: t.loadable({
      type: Status,
      load: (ids: string[], { database, account }) => loadStatuses(database, account, ids),
      sort: ({ id }) => id,
      resolve: ({ statusId }) => statusId,
    }),
    assignee: t.loadable({
      type: Account,
      nullable: true,
      load: (ids: string[], { database, account }) => loadAccounts(database, account, ids),
      sort: ({ id }) => id,
      resolve: ({ assigneeId }) => assigneeId,
    }),
    createdBy: t.loadable({
      type: Account,
      nullable: true,
      description: 'Missing if the account no longer exists.',
      load: (ids: string[], { database, account }) => loadAccounts(database, account, ids),
      sort: ({ id }) => id,
      resolve: ({ createdBy }) => createdBy,
    }),
  }),
});

builder.queryField('issue', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description: 'One issue, also of an archived project. Fails with `NOT_FOUND` if there is none.',
    type: Issue,
    args: { id: t.arg.id({ required: true, description: 'Such as SIS-12, in capitals or not.' }) },
    resolve: (_, { id }, { database, account }) => findIssue(database, account, id),
  }),
);

builder.mutationField('createIssue', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Creates an issue, at the top of its status. Fails with `PROJECT_ARCHIVED` in an archived project.',
    type: Issue,
    args: {
      project: t.arg.string({ required: true, description: "The project's prefix, in capitals or not." }),
      title: t.arg.string({ required: true }),
      description: t.arg.string({ description: 'Markdown.' }),
      status: t.arg.id({ description: "One of the project's own. Its first one if left out." }),
      priority: t.arg({ type: Priority }),
      assignee: t.arg.string({ description: 'The email of an account.' }),
    },
    resolve: (_, args, { database, account }) => createIssue(database, account, args),
  }),
);
