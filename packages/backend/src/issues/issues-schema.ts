import { Account } from '../accounts/accounts-schema.ts';
import { FOR_ACCOUNTS } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { Project, Status } from '../projects/projects-schema.ts';
import { loadProjects, loadStatuses } from '../projects/projects.ts';
import { changeIssue } from './change-issue.ts';
import { createIssue } from './create-issue.ts';
import { deleteIssue } from './delete-issue.ts';
import { formatIssueId } from './issue-id.ts';
import { countIssues, listIssues, MAX_PART_SIZE, PART_SIZE, type IssuePart as StoredPart } from './list-issues.ts';
import { moveIssue } from './move-issue.ts';
import { reopenIssue } from './reopen-issue.ts';
import { canDeleteIssue, countOpenIssues, findIssue, type Issue as StoredIssue } from './issues.ts';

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
    cancellationReason: t.exposeString('cancellationReason', {
      nullable: true,
      description: 'Plain text. Kept when reopened, so it shows again if the issue is canceled again.',
    }),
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
    assignee: t.field({ type: Account, nullable: true, resolve: ({ assigneeId }) => assigneeId }),
    createdBy: t.field({
      type: Account,
      nullable: true,
      description: 'Missing if the account no longer exists.',
      resolve: ({ createdBy }) => createdBy,
    }),
    descriptionVersion: t.exposeInt('descriptionVersion', {
      description: 'Goes up with every new description. `changeIssue` needs it to notice conflicts.',
    }),
    descriptionChangedAt: t.expose('descriptionChangedAt', { type: 'DateTime' }),
    descriptionChangedBy: t.field({
      type: Account,
      nullable: true,
      description: 'Missing if the account no longer exists.',
      resolve: ({ descriptionChangedBy }) => descriptionChangedBy,
    }),
    canDelete: t.boolean({
      description: 'Whether you can delete it: as an admin or its creator, unless the project is archived.',
      resolve: (issue, _, { account }) => canDeleteIssue(account, issue),
    }),
  }),
});

builder.objectField(Project, 'openIssueCount', (t) =>
  t.loadable({
    description: 'How many of its issues are not started or active.',
    type: 'Int',
    load: (ids: string[], { database, account }) => countOpenIssues(database, account, ids),
    resolve: ({ id }) => id,
  }),
);

const IssuePart = builder.objectRef<StoredPart>('IssuePart').implement({
  description: 'Some of the issues of a status, in their order.',
  fields: (t) => ({
    issues: t.expose('issues', { type: [Issue] }),
    next: t.exposeString('next', {
      nullable: true,
      description: 'What to pass as `after` for the issues that follow. Missing if these are the last.',
    }),
  }),
});

builder.objectFields(Status, (t) => ({
  issueCount: t.loadable({
    description: 'How many issues have this status.',
    type: 'Int',
    load: (ids: string[], { database, account }) => countIssues(database, account, ids),
    resolve: ({ id }) => id,
  }),
  issues: t.loadable({
    description:
      `Its first ${PART_SIZE.toString()} issues by default, or as many as \`first\` asks for (up to ` +
      `${MAX_PART_SIZE.toString()}), or the ones that follow \`after\`. Fails with ` +
      '`ORDER_CHANGED` if the order changed since `after`. Then load them from the start again.',
    type: IssuePart,
    args: {
      after: t.arg.string({ description: 'The `next` of the part before.' }),
      first: t.arg.int({
        defaultValue: PART_SIZE,
        description: `How many issues to get, from 1 to ${MAX_PART_SIZE.toString()}. Defaults to ${PART_SIZE.toString()}.`,
      }),
    },
    // A part of 500 costs ten times a default part, so the cost limit bounds how many issues a query returns.
    complexity: (args) => ({
      field: 1,
      multiplier: Math.max(1, Math.min(MAX_PART_SIZE, args.first ?? PART_SIZE) / PART_SIZE),
    }),
    // Loads together only what has the same arguments.
    byPath: true,
    load: (ids: string[], { database, account }, { after, first }) => listIssues(database, account, ids, after, first),
    resolve: ({ id }) => id,
  }),
}));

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

builder.mutationField('changeIssue', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Changes an issue, and saves either everything or nothing. Whatever is left out stays as it is. A new status puts the issue at the top of that status. Fails with `DESCRIPTION_CHANGED` if there is a newer description than the one this is based on, with `ISSUE_NOT_CANCELED` when changing the reason of an issue that is not canceled, and with `PROJECT_ARCHIVED` in an archived project.',
    type: Issue,
    args: {
      id: t.arg.id({ required: true, description: 'Such as SIS-12, in capitals or not.' }),
      title: t.arg.string(),
      description: t.arg.string({ description: 'Markdown. Needs `descriptionVersion`.' }),
      descriptionVersion: t.arg.int({
        description: "The issue's `descriptionVersion` when someone started to write.",
      }),
      status: t.arg.id({ description: "One of the project's own." }),
      cancellationReason: t.arg.string({
        description:
          'Plain text, up to 500 characters. Empty or null removes it. Only for canceled issues.',
      }),
      priority: t.arg({ type: Priority }),
      assignee: t.arg.string({ description: 'The email of an account, or null for nobody.' }),
    },
    resolve: (_, { id, ...changes }, { database, account }) => changeIssue(database, account, id, changes),
  }),
);

builder.mutationField('reopenIssue', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Moves a canceled issue to the top of its last open status, or to Backlog if there is none. Fails with `ISSUE_NOT_CANCELED` if it is not canceled, and with `PROJECT_ARCHIVED` in an archived project.',
    type: Issue,
    args: { id: t.arg.id({ required: true, description: 'Such as SIS-12, in capitals or not.' }) },
    resolve: (_, { id }, { database, account }) => reopenIssue(database, account, id),
  }),
);

builder.mutationField('moveIssue', (t) =>
  t.field({
    extensions: FOR_ACCOUNTS,
    description:
      'Moves an issue within its status or to another one. Fails with `PLACE_GONE` if the issue in `below` was deleted or no longer has that status, and with `PROJECT_ARCHIVED` in an archived project.',
    type: Issue,
    args: {
      id: t.arg.id({ required: true, description: 'Such as SIS-12, in capitals or not.' }),
      status: t.arg.id({ required: true, description: "One of the project's own." }),
      below: t.arg.id({ description: 'The issue to land directly under. The top of the status if left out.' }),
    },
    resolve: (_, { id, ...place }, { database, account }) => moveIssue(database, account, id, place),
  }),
);

builder.mutationField('deleteIssue', (t) =>
  t.id({
    extensions: FOR_ACCOUNTS,
    description:
      'Deletes an issue for good, and gives back its ID, which no other issue ever gets. Only for admins and whoever created it. Fails with `PROJECT_ARCHIVED` in an archived project.',
    args: { id: t.arg.id({ required: true, description: 'Such as SIS-12, in capitals or not.' }) },
    resolve: (_, { id }, { database, account }) => deleteIssue(database, account, id),
  }),
);
