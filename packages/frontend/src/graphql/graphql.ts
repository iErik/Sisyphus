/* eslint-disable */
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
/** Internal type. DO NOT USE DIRECTLY. */
type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
/** Internal type. DO NOT USE DIRECTLY. */
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** How urgent an issue is. */
export type Priority =
  | 'HIGH'
  | 'LOW'
  | 'MEDIUM'
  | 'NONE'
  | 'URGENT';

/** The color of a project's icon. */
export type ProjectColor =
  | 'BLUE'
  | 'GRAY'
  | 'GREEN'
  | 'ORANGE'
  | 'PINK'
  | 'PURPLE';

/** What an account may do. */
export type Role =
  | 'ADMIN'
  | 'MEMBER';

/** What a status means, which is comparable across projects. */
export type StatusCategory =
  | 'ACTIVE'
  | 'CANCELED'
  | 'DONE'
  | 'NOT_STARTED';

/** The color of a status. Any status can have any color, so it says nothing about the category. */
export type StatusColor =
  | 'BLUE'
  | 'GRAY'
  | 'GREEN'
  | 'ORANGE'
  | 'PINK'
  | 'PURPLE'
  | 'RED'
  | 'YELLOW';

export type RevokeInviteMutationVariables = Exact<{
  id: string | number;
}>;


export type RevokeInviteMutation = { revokeInvite: { id: string } };

export type CreateInviteMutationVariables = Exact<{
  role: Role;
  expiresAt: string;
  note: string;
}>;


export type CreateInviteMutation = { createInvite: { link: string, invite: { id: string, note: string | null, role: Role, expiresAt: string } } };

export type EmailInviteMutationVariables = Exact<{
  token: string;
  email: string;
}>;


export type EmailInviteMutation = { emailInvite: { id: string } };

export type CreateResetLinkMutationVariables = Exact<{
  email: string;
}>;


export type CreateResetLinkMutation = { createResetLink: { link: string, resetLink: { id: string, email: string, expiresAt: string } } };

export type RevokeResetLinkMutationVariables = Exact<{
  id: string | number;
}>;


export type RevokeResetLinkMutation = { revokeResetLink: { id: string } };

export type EmailResetLinkMutationVariables = Exact<{
  token: string;
}>;


export type EmailResetLinkMutation = { emailResetLink: { id: string } };

export type CreateProjectMutationVariables = Exact<{
  name: string;
  description?: string | null | undefined;
  color: ProjectColor;
  prefix: string;
}>;


export type CreateProjectMutation = { createProject: { id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, links: Array<{ id: string, name: string | null, url: string }> } };

export type SuggestedPrefixQueryVariables = Exact<{
  name: string;
}>;


export type SuggestedPrefixQuery = { suggestedPrefix: string };

export type ChangeProjectMutationVariables = Exact<{
  id: string | number;
  name?: string | null | undefined;
  description?: string | null | undefined;
  color?: ProjectColor | null | undefined;
  prefix?: string | null | undefined;
}>;


export type ChangeProjectMutation = { changeProject: { description: string | null, hasIssues: boolean, id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number }>, links: Array<{ id: string, name: string | null, url: string }> } };

export type AddProjectLinkMutationVariables = Exact<{
  projectId: string | number;
  url: string;
  name?: string | null | undefined;
}>;


export type AddProjectLinkMutation = { addProjectLink: { id: string, name: string | null, url: string } };

export type ChangeProjectLinkMutationVariables = Exact<{
  id: string | number;
  url?: string | null | undefined;
  name?: string | null | undefined;
}>;


export type ChangeProjectLinkMutation = { changeProjectLink: { id: string, name: string | null, url: string } };

export type RemoveProjectLinkMutationVariables = Exact<{
  id: string | number;
}>;


export type RemoveProjectLinkMutation = { removeProjectLink: { id: string } };

export type MoveProjectLinkMutationVariables = Exact<{
  id: string | number;
  below?: string | number | null | undefined;
}>;


export type MoveProjectLinkMutation = { moveProjectLink: { id: string } };

export type ChangeMyEmailMutationVariables = Exact<{
  email: string;
  currentPassword: string;
}>;


export type ChangeMyEmailMutation = { changeMyEmail: { name: string, email: string } };

export type ChangeMyPasswordMutationVariables = Exact<{
  newPassword: string;
  currentPassword: string;
}>;


export type ChangeMyPasswordMutation = { changeMyPassword: { email: string } };

export type ChangeMyNameMutationVariables = Exact<{
  name: string;
}>;


export type ChangeMyNameMutation = { changeMyName: { name: string, email: string } };

export type AccountsQueryVariables = Exact<{ [key: string]: never; }>;


export type AccountsQuery = { accounts: Array<{ name: string, email: string, role: Role }> };

export type ArchiveProjectMutationVariables = Exact<{
  id: string | number;
}>;


export type ArchiveProjectMutation = { project: { description: string | null, hasIssues: boolean, id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number }>, links: Array<{ id: string, name: string | null, url: string }> } };

export type RestoreProjectMutationVariables = Exact<{
  id: string | number;
}>;


export type RestoreProjectMutation = { project: { description: string | null, hasIssues: boolean, id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number }>, links: Array<{ id: string, name: string | null, url: string }> } };

export type CanEmailLinksQueryVariables = Exact<{ [key: string]: never; }>;


export type CanEmailLinksQuery = { canEmailLinks: boolean };

export type InvitesQueryVariables = Exact<{ [key: string]: never; }>;


export type InvitesQuery = { invites: Array<{ id: string, note: string | null, role: Role, expiresAt: string }> };

export type ChangeIssueMutationVariables = Exact<{
  id: string | number;
  status?: string | number | null | undefined;
  priority?: Priority | null | undefined;
  assignee?: string | null | undefined;
}>;


export type ChangeIssueMutation = { changeIssue: { id: string, title: string, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null, status: { id: string, name: string, color: StatusColor, category: StatusCategory } } };

export type IssueFieldsFragment = { id: string, title: string, description: string, descriptionVersion: number, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null, status: { id: string, name: string, color: StatusColor, category: StatusCategory } };

export type IssueQueryVariables = Exact<{
  id: string | number;
}>;


export type IssueQuery = { issue: { id: string, title: string, description: string, descriptionVersion: number, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null, status: { id: string, name: string, color: StatusColor, category: StatusCategory } } };

export type ChangeIssueDescriptionMutationVariables = Exact<{
  id: string | number;
  description: string;
  descriptionVersion: number;
}>;


export type ChangeIssueDescriptionMutation = { changeIssue: { id: string, title: string, description: string, descriptionVersion: number, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null, status: { id: string, name: string, color: StatusColor, category: StatusCategory } } };

export type IssuePartFragment = { next: string | null, issues: Array<{ id: string, title: string, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null }> };

export type ProjectIssuesQueryVariables = Exact<{
  prefix: string;
}>;


export type ProjectIssuesQuery = { project: { id: string, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, issueCount: number, issues: { next: string | null, issues: Array<{ id: string, title: string, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null }> } }> } };

export type MoreIssuesQueryVariables = Exact<{
  status: string | number;
  after?: string | null | undefined;
  first?: number | null | undefined;
}>;


export type MoreIssuesQuery = { status: { issueCount: number, issues: { next: string | null, issues: Array<{ id: string, title: string, priority: Priority, canDelete: boolean, assignee: { name: string, email: string } | null }> } } };

export type DeleteIssueMutationVariables = Exact<{
  id: string | number;
}>;


export type DeleteIssueMutation = { deleteIssue: string };

export type ProjectFieldsFragment = { id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, links: Array<{ id: string, name: string | null, url: string }> };

export type ProjectsQueryVariables = Exact<{ [key: string]: never; }>;


export type ProjectsQuery = { projects: Array<{ id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, links: Array<{ id: string, name: string | null, url: string }> }> };

export type ProjectQueryVariables = Exact<{
  prefix: string;
}>;


export type ProjectQuery = { project: { id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, links: Array<{ id: string, name: string | null, url: string }> } };

export type ProjectSettingsFieldsFragment = { description: string | null, hasIssues: boolean, id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number }>, links: Array<{ id: string, name: string | null, url: string }> };

export type ProjectSettingsQueryVariables = Exact<{
  prefix: string;
}>;


export type ProjectSettingsQuery = { project: { description: string | null, hasIssues: boolean, id: string, name: string, color: ProjectColor, prefix: string, archivedAt: string | null, openIssueCount: number, statuses: Array<{ id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number }>, links: Array<{ id: string, name: string | null, url: string }> } };

export type ResetLinksQueryVariables = Exact<{ [key: string]: never; }>;


export type ResetLinksQuery = { resetLinks: Array<{ id: string, email: string, expiresAt: string }> };

export type ServerInfoQueryVariables = Exact<{ [key: string]: never; }>;


export type ServerInfoQuery = { server: { version: string, sourceUrl: string } };

export type StatusFieldsFragment = { id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number };

export type AddStatusMutationVariables = Exact<{
  projectId: string | number;
  category: StatusCategory;
  name: string;
  color?: StatusColor | null | undefined;
}>;


export type AddStatusMutation = { addStatus: { id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number } };

export type ChangeStatusMutationVariables = Exact<{
  id: string | number;
  name?: string | null | undefined;
  color?: StatusColor | null | undefined;
}>;


export type ChangeStatusMutation = { changeStatus: { id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number } };

export type MoveStatusMutationVariables = Exact<{
  id: string | number;
  below?: string | number | null | undefined;
}>;


export type MoveStatusMutation = { moveStatus: { id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number } };

export type DeleteStatusMutationVariables = Exact<{
  id: string | number;
  moveTo?: string | number | null | undefined;
  expectedIssues?: number | null | undefined;
}>;


export type DeleteStatusMutation = { deleteStatus: { id: string, name: string, category: StatusCategory, color: StatusColor, isBacklog: boolean, issueCount: number } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}
export const IssueFieldsFragmentDoc = new TypedDocumentString(`
    fragment IssueFields on Issue {
  id
  title
  description
  descriptionVersion
  priority
  canDelete
  assignee {
    name
    email
  }
  status {
    id
    name
    color
    category
  }
}
    `, {"fragmentName":"IssueFields"}) as unknown as TypedDocumentString<IssueFieldsFragment, unknown>;
export const IssuePartFragmentDoc = new TypedDocumentString(`
    fragment IssuePart on IssuePart {
  issues {
    id
    title
    priority
    canDelete
    assignee {
      name
      email
    }
  }
  next
}
    `, {"fragmentName":"IssuePart"}) as unknown as TypedDocumentString<IssuePartFragment, unknown>;
export const ProjectFieldsFragmentDoc = new TypedDocumentString(`
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
    `, {"fragmentName":"ProjectFields"}) as unknown as TypedDocumentString<ProjectFieldsFragment, unknown>;
export const StatusFieldsFragmentDoc = new TypedDocumentString(`
    fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}
    `, {"fragmentName":"StatusFields"}) as unknown as TypedDocumentString<StatusFieldsFragment, unknown>;
export const ProjectSettingsFieldsFragmentDoc = new TypedDocumentString(`
    fragment ProjectSettingsFields on Project {
  ...ProjectFields
  description
  hasIssues
  statuses {
    ...StatusFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`, {"fragmentName":"ProjectSettingsFields"}) as unknown as TypedDocumentString<ProjectSettingsFieldsFragment, unknown>;
export const RevokeInviteDocument = new TypedDocumentString(`
    mutation RevokeInvite($id: ID!) {
  revokeInvite(id: $id) {
    id
  }
}
    `) as unknown as TypedDocumentString<RevokeInviteMutation, RevokeInviteMutationVariables>;
export const CreateInviteDocument = new TypedDocumentString(`
    mutation CreateInvite($role: Role!, $expiresAt: DateTime!, $note: String!) {
  createInvite(role: $role, expiresAt: $expiresAt, note: $note) {
    link
    invite {
      id
      note
      role
      expiresAt
    }
  }
}
    `) as unknown as TypedDocumentString<CreateInviteMutation, CreateInviteMutationVariables>;
export const EmailInviteDocument = new TypedDocumentString(`
    mutation EmailInvite($token: String!, $email: String!) {
  emailInvite(token: $token, email: $email) {
    id
  }
}
    `) as unknown as TypedDocumentString<EmailInviteMutation, EmailInviteMutationVariables>;
export const CreateResetLinkDocument = new TypedDocumentString(`
    mutation CreateResetLink($email: String!) {
  createResetLink(email: $email) {
    link
    resetLink {
      id
      email
      expiresAt
    }
  }
}
    `) as unknown as TypedDocumentString<CreateResetLinkMutation, CreateResetLinkMutationVariables>;
export const RevokeResetLinkDocument = new TypedDocumentString(`
    mutation RevokeResetLink($id: ID!) {
  revokeResetLink(id: $id) {
    id
  }
}
    `) as unknown as TypedDocumentString<RevokeResetLinkMutation, RevokeResetLinkMutationVariables>;
export const EmailResetLinkDocument = new TypedDocumentString(`
    mutation EmailResetLink($token: String!) {
  emailResetLink(token: $token) {
    id
  }
}
    `) as unknown as TypedDocumentString<EmailResetLinkMutation, EmailResetLinkMutationVariables>;
export const CreateProjectDocument = new TypedDocumentString(`
    mutation CreateProject($name: String!, $description: String, $color: ProjectColor!, $prefix: String!) {
  createProject(
    name: $name
    description: $description
    color: $color
    prefix: $prefix
  ) {
    ...ProjectFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}`) as unknown as TypedDocumentString<CreateProjectMutation, CreateProjectMutationVariables>;
export const SuggestedPrefixDocument = new TypedDocumentString(`
    query SuggestedPrefix($name: String!) {
  suggestedPrefix(name: $name)
}
    `) as unknown as TypedDocumentString<SuggestedPrefixQuery, SuggestedPrefixQueryVariables>;
export const ChangeProjectDocument = new TypedDocumentString(`
    mutation ChangeProject($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {
  changeProject(
    id: $id
    name: $name
    description: $description
    color: $color
    prefix: $prefix
  ) {
    ...ProjectSettingsFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
fragment ProjectSettingsFields on Project {
  ...ProjectFields
  description
  hasIssues
  statuses {
    ...StatusFields
  }
}
fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<ChangeProjectMutation, ChangeProjectMutationVariables>;
export const AddProjectLinkDocument = new TypedDocumentString(`
    mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) {
  addProjectLink(projectId: $projectId, url: $url, name: $name) {
    id
    name
    url
  }
}
    `) as unknown as TypedDocumentString<AddProjectLinkMutation, AddProjectLinkMutationVariables>;
export const ChangeProjectLinkDocument = new TypedDocumentString(`
    mutation ChangeProjectLink($id: ID!, $url: String, $name: String) {
  changeProjectLink(id: $id, url: $url, name: $name) {
    id
    name
    url
  }
}
    `) as unknown as TypedDocumentString<ChangeProjectLinkMutation, ChangeProjectLinkMutationVariables>;
export const RemoveProjectLinkDocument = new TypedDocumentString(`
    mutation RemoveProjectLink($id: ID!) {
  removeProjectLink(id: $id) {
    id
  }
}
    `) as unknown as TypedDocumentString<RemoveProjectLinkMutation, RemoveProjectLinkMutationVariables>;
export const MoveProjectLinkDocument = new TypedDocumentString(`
    mutation MoveProjectLink($id: ID!, $below: ID) {
  moveProjectLink(id: $id, below: $below) {
    id
  }
}
    `) as unknown as TypedDocumentString<MoveProjectLinkMutation, MoveProjectLinkMutationVariables>;
export const ChangeMyEmailDocument = new TypedDocumentString(`
    mutation ChangeMyEmail($email: String!, $currentPassword: String!) {
  changeMyEmail(email: $email, currentPassword: $currentPassword) {
    name
    email
  }
}
    `) as unknown as TypedDocumentString<ChangeMyEmailMutation, ChangeMyEmailMutationVariables>;
export const ChangeMyPasswordDocument = new TypedDocumentString(`
    mutation ChangeMyPassword($newPassword: String!, $currentPassword: String!) {
  changeMyPassword(newPassword: $newPassword, currentPassword: $currentPassword) {
    email
  }
}
    `) as unknown as TypedDocumentString<ChangeMyPasswordMutation, ChangeMyPasswordMutationVariables>;
export const ChangeMyNameDocument = new TypedDocumentString(`
    mutation ChangeMyName($name: String!) {
  changeMyName(name: $name) {
    name
    email
  }
}
    `) as unknown as TypedDocumentString<ChangeMyNameMutation, ChangeMyNameMutationVariables>;
export const AccountsDocument = new TypedDocumentString(`
    query Accounts {
  accounts {
    name
    email
    role
  }
}
    `) as unknown as TypedDocumentString<AccountsQuery, AccountsQueryVariables>;
export const ArchiveProjectDocument = new TypedDocumentString(`
    mutation ArchiveProject($id: ID!) {
  project: archiveProject(id: $id) {
    ...ProjectSettingsFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
fragment ProjectSettingsFields on Project {
  ...ProjectFields
  description
  hasIssues
  statuses {
    ...StatusFields
  }
}
fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<ArchiveProjectMutation, ArchiveProjectMutationVariables>;
export const RestoreProjectDocument = new TypedDocumentString(`
    mutation RestoreProject($id: ID!) {
  project: restoreProject(id: $id) {
    ...ProjectSettingsFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
fragment ProjectSettingsFields on Project {
  ...ProjectFields
  description
  hasIssues
  statuses {
    ...StatusFields
  }
}
fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<RestoreProjectMutation, RestoreProjectMutationVariables>;
export const CanEmailLinksDocument = new TypedDocumentString(`
    query CanEmailLinks {
  canEmailLinks
}
    `) as unknown as TypedDocumentString<CanEmailLinksQuery, CanEmailLinksQueryVariables>;
export const InvitesDocument = new TypedDocumentString(`
    query Invites {
  invites {
    id
    note
    role
    expiresAt
  }
}
    `) as unknown as TypedDocumentString<InvitesQuery, InvitesQueryVariables>;
export const ChangeIssueDocument = new TypedDocumentString(`
    mutation ChangeIssue($id: ID!, $status: ID, $priority: Priority, $assignee: String) {
  changeIssue(id: $id, status: $status, priority: $priority, assignee: $assignee) {
    id
    title
    priority
    canDelete
    assignee {
      name
      email
    }
    status {
      id
      name
      color
      category
    }
  }
}
    `) as unknown as TypedDocumentString<ChangeIssueMutation, ChangeIssueMutationVariables>;
export const IssueDocument = new TypedDocumentString(`
    query Issue($id: ID!) {
  issue(id: $id) {
    ...IssueFields
  }
}
    fragment IssueFields on Issue {
  id
  title
  description
  descriptionVersion
  priority
  canDelete
  assignee {
    name
    email
  }
  status {
    id
    name
    color
    category
  }
}`) as unknown as TypedDocumentString<IssueQuery, IssueQueryVariables>;
export const ChangeIssueDescriptionDocument = new TypedDocumentString(`
    mutation ChangeIssueDescription($id: ID!, $description: String!, $descriptionVersion: Int!) {
  changeIssue(
    id: $id
    description: $description
    descriptionVersion: $descriptionVersion
  ) {
    ...IssueFields
  }
}
    fragment IssueFields on Issue {
  id
  title
  description
  descriptionVersion
  priority
  canDelete
  assignee {
    name
    email
  }
  status {
    id
    name
    color
    category
  }
}`) as unknown as TypedDocumentString<ChangeIssueDescriptionMutation, ChangeIssueDescriptionMutationVariables>;
export const ProjectIssuesDocument = new TypedDocumentString(`
    query ProjectIssues($prefix: String!) {
  project(prefix: $prefix) {
    id
    statuses {
      id
      name
      category
      color
      issueCount
      issues {
        ...IssuePart
      }
    }
  }
}
    fragment IssuePart on IssuePart {
  issues {
    id
    title
    priority
    canDelete
    assignee {
      name
      email
    }
  }
  next
}`) as unknown as TypedDocumentString<ProjectIssuesQuery, ProjectIssuesQueryVariables>;
export const MoreIssuesDocument = new TypedDocumentString(`
    query MoreIssues($status: ID!, $after: String, $first: Int) {
  status(id: $status) {
    issueCount
    issues(after: $after, first: $first) {
      ...IssuePart
    }
  }
}
    fragment IssuePart on IssuePart {
  issues {
    id
    title
    priority
    canDelete
    assignee {
      name
      email
    }
  }
  next
}`) as unknown as TypedDocumentString<MoreIssuesQuery, MoreIssuesQueryVariables>;
export const DeleteIssueDocument = new TypedDocumentString(`
    mutation DeleteIssue($id: ID!) {
  deleteIssue(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteIssueMutation, DeleteIssueMutationVariables>;
export const ProjectsDocument = new TypedDocumentString(`
    query Projects {
  projects(includeArchived: true) {
    ...ProjectFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}`) as unknown as TypedDocumentString<ProjectsQuery, ProjectsQueryVariables>;
export const ProjectDocument = new TypedDocumentString(`
    query Project($prefix: String!) {
  project(prefix: $prefix) {
    ...ProjectFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}`) as unknown as TypedDocumentString<ProjectQuery, ProjectQueryVariables>;
export const ProjectSettingsDocument = new TypedDocumentString(`
    query ProjectSettings($prefix: String!) {
  project(prefix: $prefix) {
    ...ProjectSettingsFields
  }
}
    fragment ProjectFields on Project {
  id
  name
  color
  prefix
  archivedAt
  openIssueCount
  links {
    id
    name
    url
  }
}
fragment ProjectSettingsFields on Project {
  ...ProjectFields
  description
  hasIssues
  statuses {
    ...StatusFields
  }
}
fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<ProjectSettingsQuery, ProjectSettingsQueryVariables>;
export const ResetLinksDocument = new TypedDocumentString(`
    query ResetLinks {
  resetLinks {
    id
    email
    expiresAt
  }
}
    `) as unknown as TypedDocumentString<ResetLinksQuery, ResetLinksQueryVariables>;
export const ServerInfoDocument = new TypedDocumentString(`
    query ServerInfo {
  server {
    version
    sourceUrl
  }
}
    `) as unknown as TypedDocumentString<ServerInfoQuery, ServerInfoQueryVariables>;
export const AddStatusDocument = new TypedDocumentString(`
    mutation AddStatus($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {
  addStatus(
    projectId: $projectId
    category: $category
    name: $name
    color: $color
  ) {
    ...StatusFields
  }
}
    fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<AddStatusMutation, AddStatusMutationVariables>;
export const ChangeStatusDocument = new TypedDocumentString(`
    mutation ChangeStatus($id: ID!, $name: String, $color: StatusColor) {
  changeStatus(id: $id, name: $name, color: $color) {
    ...StatusFields
  }
}
    fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<ChangeStatusMutation, ChangeStatusMutationVariables>;
export const MoveStatusDocument = new TypedDocumentString(`
    mutation MoveStatus($id: ID!, $below: ID) {
  moveStatus(id: $id, below: $below) {
    ...StatusFields
  }
}
    fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<MoveStatusMutation, MoveStatusMutationVariables>;
export const DeleteStatusDocument = new TypedDocumentString(`
    mutation DeleteStatus($id: ID!, $moveTo: ID, $expectedIssues: Int) {
  deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {
    ...StatusFields
  }
}
    fragment StatusFields on Status {
  id
  name
  category
  color
  isBacklog
  issueCount
}`) as unknown as TypedDocumentString<DeleteStatusMutation, DeleteStatusMutationVariables>;