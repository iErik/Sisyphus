/* eslint-disable */
import * as types from './graphql';



/**
 * Map of all GraphQL operations in the project.
 *
 * This map has several performance disadvantages:
 * 1. It is not tree-shakeable, so it will include all operations in the project.
 * 2. It is not minifiable, so the string of a GraphQL query will be multiple times inside the bundle.
 * 3. It does not support dead code elimination, so it will add unused operations.
 *
 * Therefore it is highly recommended to use the babel or swc plugin for production.
 * Learn more about it here: https://the-guild.dev/graphql/codegen/plugins/presets/preset-client#reducing-bundle-size
 */
type Documents = {
    "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id) {\n      id\n    }\n  }\n": typeof types.RevokeInviteDocument,
    "\n  mutation CreateInvite($role: Role!, $expiresAt: DateTime!, $note: String!) {\n    createInvite(role: $role, expiresAt: $expiresAt, note: $note) {\n      link\n      invite {\n        id\n        note\n        role\n        expiresAt\n      }\n    }\n  }\n": typeof types.CreateInviteDocument,
    "\n  mutation EmailInvite($token: String!, $email: String!) {\n    emailInvite(token: $token, email: $email) {\n      id\n    }\n  }\n": typeof types.EmailInviteDocument,
    "\n  mutation CreateResetLink($email: String!) {\n    createResetLink(email: $email) {\n      link\n      resetLink {\n        id\n        email\n        expiresAt\n      }\n    }\n  }\n": typeof types.CreateResetLinkDocument,
    "\n  mutation RevokeResetLink($id: ID!) {\n    revokeResetLink(id: $id) {\n      id\n    }\n  }\n": typeof types.RevokeResetLinkDocument,
    "\n  mutation EmailResetLink($token: String!) {\n    emailResetLink(token: $token) {\n      id\n    }\n  }\n": typeof types.EmailResetLinkDocument,
    "\n  mutation CreateProject($name: String!, $description: String, $color: ProjectColor!, $prefix: String!) {\n    createProject(name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n": typeof types.CreateProjectDocument,
    "\n  query SuggestedPrefix($name: String!) {\n    suggestedPrefix(name: $name)\n  }\n": typeof types.SuggestedPrefixDocument,
    "\n  mutation ChangeProject($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {\n    changeProject(id: $id, name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n": typeof types.ChangeProjectDocument,
    "mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) { addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }": typeof types.AddProjectLinkDocument,
    "mutation ChangeProjectLink($id: ID!, $url: String, $name: String) { changeProjectLink(id: $id, url: $url, name: $name) { id name url } }": typeof types.ChangeProjectLinkDocument,
    "mutation RemoveProjectLink($id: ID!) { removeProjectLink(id: $id) { id } }": typeof types.RemoveProjectLinkDocument,
    "mutation MoveProjectLink($id: ID!, $below: ID) { moveProjectLink(id: $id, below: $below) { id } }": typeof types.MoveProjectLinkDocument,
    "\n  mutation ChangeMyEmail($email: String!, $currentPassword: String!) {\n    changeMyEmail(email: $email, currentPassword: $currentPassword) {\n      name\n      email\n    }\n  }\n": typeof types.ChangeMyEmailDocument,
    "\n  mutation ChangeMyPassword($newPassword: String!, $currentPassword: String!) {\n    changeMyPassword(newPassword: $newPassword, currentPassword: $currentPassword) {\n      email\n    }\n  }\n": typeof types.ChangeMyPasswordDocument,
    "\n  mutation ChangeMyName($name: String!) {\n    changeMyName(name: $name) {\n      name\n      email\n    }\n  }\n": typeof types.ChangeMyNameDocument,
    "\n  query Accounts {\n    accounts {\n      name\n      email\n      role\n    }\n  }\n": typeof types.AccountsDocument,
    "\n  mutation ArchiveProject($id: ID!) {\n    project: archiveProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n": typeof types.ArchiveProjectDocument,
    "\n  mutation RestoreProject($id: ID!) {\n    project: restoreProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n": typeof types.RestoreProjectDocument,
    "\n  query CanEmailLinks {\n    canEmailLinks\n  }\n": typeof types.CanEmailLinksDocument,
    "\n  query Invites {\n    invites {\n      id\n      note\n      role\n      expiresAt\n    }\n  }\n": typeof types.InvitesDocument,
    "\n  mutation ChangeIssue($id: ID!, $status: ID, $priority: Priority, $assignee: String) {\n    changeIssue(id: $id, status: $status, priority: $priority, assignee: $assignee) {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n      status {\n        id\n        name\n        color\n        category\n      }\n    }\n  }\n": typeof types.ChangeIssueDocument,
    "\n  fragment IssueFields on Issue {\n    id\n    title\n    description\n    descriptionVersion\n    priority\n    canDelete\n    assignee {\n      name\n      email\n    }\n    status {\n      id\n      name\n      color\n      category\n    }\n  }\n": typeof types.IssueFieldsFragmentDoc,
    "\n  query Issue($id: ID!) {\n    issue(id: $id) {\n      ...IssueFields\n    }\n  }\n": typeof types.IssueDocument,
    "\n  mutation ChangeIssueDescription($id: ID!, $description: String!, $descriptionVersion: Int!) {\n    changeIssue(id: $id, description: $description, descriptionVersion: $descriptionVersion) {\n      ...IssueFields\n    }\n  }\n": typeof types.ChangeIssueDescriptionDocument,
    "\n  fragment IssuePart on IssuePart {\n    issues {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n    }\n    next\n  }\n": typeof types.IssuePartFragmentDoc,
    "\n  query ProjectIssues($prefix: String!) {\n    project(prefix: $prefix) {\n      id\n      statuses {\n        id\n        name\n        category\n        color\n        issueCount\n        issues {\n          ...IssuePart\n        }\n      }\n    }\n  }\n": typeof types.ProjectIssuesDocument,
    "\n  query MoreIssues($status: ID!, $after: String, $first: Int) {\n    status(id: $status) {\n      issueCount\n      issues(after: $after, first: $first) {\n        ...IssuePart\n      }\n    }\n  }\n": typeof types.MoreIssuesDocument,
    "\n  mutation DeleteIssue($id: ID!) {\n    deleteIssue(id: $id)\n  }\n": typeof types.DeleteIssueDocument,
    "\n  fragment ProjectFields on Project {\n    id\n    name\n    color\n    prefix\n    archivedAt\n    openIssueCount\n    links {\n      id\n      name\n      url\n    }\n  }\n": typeof types.ProjectFieldsFragmentDoc,
    "\n  query Projects {\n    projects(includeArchived: true) {\n      ...ProjectFields\n    }\n  }\n": typeof types.ProjectsDocument,
    "\n  query Project($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n": typeof types.ProjectDocument,
    "\n  fragment ProjectSettingsFields on Project {\n    ...ProjectFields\n    description\n    hasIssues\n    statuses {\n      ...StatusFields\n    }\n  }\n": typeof types.ProjectSettingsFieldsFragmentDoc,
    "\n  query ProjectSettings($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n": typeof types.ProjectSettingsDocument,
    "\n  query ResetLinks {\n    resetLinks {\n      id\n      email\n      expiresAt\n    }\n  }\n": typeof types.ResetLinksDocument,
    "\n  query ServerInfo {\n    server {\n      version\n      sourceUrl\n    }\n  }\n": typeof types.ServerInfoDocument,
    "fragment StatusFields on Status { id name category color isBacklog issueCount }": typeof types.StatusFieldsFragmentDoc,
    "\n  mutation AddStatus($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {\n    addStatus(projectId: $projectId, category: $category, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n": typeof types.AddStatusDocument,
    "\n  mutation ChangeStatus($id: ID!, $name: String, $color: StatusColor) {\n    changeStatus(id: $id, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n": typeof types.ChangeStatusDocument,
    "\n  mutation MoveStatus($id: ID!, $below: ID) {\n    moveStatus(id: $id, below: $below) {\n      ...StatusFields\n    }\n  }\n": typeof types.MoveStatusDocument,
    "\n  mutation DeleteStatus($id: ID!, $moveTo: ID, $expectedIssues: Int) {\n    deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {\n      ...StatusFields\n    }\n  }\n": typeof types.DeleteStatusDocument,
};
const documents: Documents = {
    "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id) {\n      id\n    }\n  }\n": types.RevokeInviteDocument,
    "\n  mutation CreateInvite($role: Role!, $expiresAt: DateTime!, $note: String!) {\n    createInvite(role: $role, expiresAt: $expiresAt, note: $note) {\n      link\n      invite {\n        id\n        note\n        role\n        expiresAt\n      }\n    }\n  }\n": types.CreateInviteDocument,
    "\n  mutation EmailInvite($token: String!, $email: String!) {\n    emailInvite(token: $token, email: $email) {\n      id\n    }\n  }\n": types.EmailInviteDocument,
    "\n  mutation CreateResetLink($email: String!) {\n    createResetLink(email: $email) {\n      link\n      resetLink {\n        id\n        email\n        expiresAt\n      }\n    }\n  }\n": types.CreateResetLinkDocument,
    "\n  mutation RevokeResetLink($id: ID!) {\n    revokeResetLink(id: $id) {\n      id\n    }\n  }\n": types.RevokeResetLinkDocument,
    "\n  mutation EmailResetLink($token: String!) {\n    emailResetLink(token: $token) {\n      id\n    }\n  }\n": types.EmailResetLinkDocument,
    "\n  mutation CreateProject($name: String!, $description: String, $color: ProjectColor!, $prefix: String!) {\n    createProject(name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n": types.CreateProjectDocument,
    "\n  query SuggestedPrefix($name: String!) {\n    suggestedPrefix(name: $name)\n  }\n": types.SuggestedPrefixDocument,
    "\n  mutation ChangeProject($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {\n    changeProject(id: $id, name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n": types.ChangeProjectDocument,
    "mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) { addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }": types.AddProjectLinkDocument,
    "mutation ChangeProjectLink($id: ID!, $url: String, $name: String) { changeProjectLink(id: $id, url: $url, name: $name) { id name url } }": types.ChangeProjectLinkDocument,
    "mutation RemoveProjectLink($id: ID!) { removeProjectLink(id: $id) { id } }": types.RemoveProjectLinkDocument,
    "mutation MoveProjectLink($id: ID!, $below: ID) { moveProjectLink(id: $id, below: $below) { id } }": types.MoveProjectLinkDocument,
    "\n  mutation ChangeMyEmail($email: String!, $currentPassword: String!) {\n    changeMyEmail(email: $email, currentPassword: $currentPassword) {\n      name\n      email\n    }\n  }\n": types.ChangeMyEmailDocument,
    "\n  mutation ChangeMyPassword($newPassword: String!, $currentPassword: String!) {\n    changeMyPassword(newPassword: $newPassword, currentPassword: $currentPassword) {\n      email\n    }\n  }\n": types.ChangeMyPasswordDocument,
    "\n  mutation ChangeMyName($name: String!) {\n    changeMyName(name: $name) {\n      name\n      email\n    }\n  }\n": types.ChangeMyNameDocument,
    "\n  query Accounts {\n    accounts {\n      name\n      email\n      role\n    }\n  }\n": types.AccountsDocument,
    "\n  mutation ArchiveProject($id: ID!) {\n    project: archiveProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n": types.ArchiveProjectDocument,
    "\n  mutation RestoreProject($id: ID!) {\n    project: restoreProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n": types.RestoreProjectDocument,
    "\n  query CanEmailLinks {\n    canEmailLinks\n  }\n": types.CanEmailLinksDocument,
    "\n  query Invites {\n    invites {\n      id\n      note\n      role\n      expiresAt\n    }\n  }\n": types.InvitesDocument,
    "\n  mutation ChangeIssue($id: ID!, $status: ID, $priority: Priority, $assignee: String) {\n    changeIssue(id: $id, status: $status, priority: $priority, assignee: $assignee) {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n      status {\n        id\n        name\n        color\n        category\n      }\n    }\n  }\n": types.ChangeIssueDocument,
    "\n  fragment IssueFields on Issue {\n    id\n    title\n    description\n    descriptionVersion\n    priority\n    canDelete\n    assignee {\n      name\n      email\n    }\n    status {\n      id\n      name\n      color\n      category\n    }\n  }\n": types.IssueFieldsFragmentDoc,
    "\n  query Issue($id: ID!) {\n    issue(id: $id) {\n      ...IssueFields\n    }\n  }\n": types.IssueDocument,
    "\n  mutation ChangeIssueDescription($id: ID!, $description: String!, $descriptionVersion: Int!) {\n    changeIssue(id: $id, description: $description, descriptionVersion: $descriptionVersion) {\n      ...IssueFields\n    }\n  }\n": types.ChangeIssueDescriptionDocument,
    "\n  fragment IssuePart on IssuePart {\n    issues {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n    }\n    next\n  }\n": types.IssuePartFragmentDoc,
    "\n  query ProjectIssues($prefix: String!) {\n    project(prefix: $prefix) {\n      id\n      statuses {\n        id\n        name\n        category\n        color\n        issueCount\n        issues {\n          ...IssuePart\n        }\n      }\n    }\n  }\n": types.ProjectIssuesDocument,
    "\n  query MoreIssues($status: ID!, $after: String, $first: Int) {\n    status(id: $status) {\n      issueCount\n      issues(after: $after, first: $first) {\n        ...IssuePart\n      }\n    }\n  }\n": types.MoreIssuesDocument,
    "\n  mutation DeleteIssue($id: ID!) {\n    deleteIssue(id: $id)\n  }\n": types.DeleteIssueDocument,
    "\n  fragment ProjectFields on Project {\n    id\n    name\n    color\n    prefix\n    archivedAt\n    openIssueCount\n    links {\n      id\n      name\n      url\n    }\n  }\n": types.ProjectFieldsFragmentDoc,
    "\n  query Projects {\n    projects(includeArchived: true) {\n      ...ProjectFields\n    }\n  }\n": types.ProjectsDocument,
    "\n  query Project($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n": types.ProjectDocument,
    "\n  fragment ProjectSettingsFields on Project {\n    ...ProjectFields\n    description\n    hasIssues\n    statuses {\n      ...StatusFields\n    }\n  }\n": types.ProjectSettingsFieldsFragmentDoc,
    "\n  query ProjectSettings($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n": types.ProjectSettingsDocument,
    "\n  query ResetLinks {\n    resetLinks {\n      id\n      email\n      expiresAt\n    }\n  }\n": types.ResetLinksDocument,
    "\n  query ServerInfo {\n    server {\n      version\n      sourceUrl\n    }\n  }\n": types.ServerInfoDocument,
    "fragment StatusFields on Status { id name category color isBacklog issueCount }": types.StatusFieldsFragmentDoc,
    "\n  mutation AddStatus($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {\n    addStatus(projectId: $projectId, category: $category, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n": types.AddStatusDocument,
    "\n  mutation ChangeStatus($id: ID!, $name: String, $color: StatusColor) {\n    changeStatus(id: $id, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n": types.ChangeStatusDocument,
    "\n  mutation MoveStatus($id: ID!, $below: ID) {\n    moveStatus(id: $id, below: $below) {\n      ...StatusFields\n    }\n  }\n": types.MoveStatusDocument,
    "\n  mutation DeleteStatus($id: ID!, $moveTo: ID, $expectedIssues: Int) {\n    deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {\n      ...StatusFields\n    }\n  }\n": types.DeleteStatusDocument,
};

/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeInvite($id: ID!) {\n    revokeInvite(id: $id) {\n      id\n    }\n  }\n"): typeof import('./graphql').RevokeInviteDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateInvite($role: Role!, $expiresAt: DateTime!, $note: String!) {\n    createInvite(role: $role, expiresAt: $expiresAt, note: $note) {\n      link\n      invite {\n        id\n        note\n        role\n        expiresAt\n      }\n    }\n  }\n"): typeof import('./graphql').CreateInviteDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation EmailInvite($token: String!, $email: String!) {\n    emailInvite(token: $token, email: $email) {\n      id\n    }\n  }\n"): typeof import('./graphql').EmailInviteDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateResetLink($email: String!) {\n    createResetLink(email: $email) {\n      link\n      resetLink {\n        id\n        email\n        expiresAt\n      }\n    }\n  }\n"): typeof import('./graphql').CreateResetLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RevokeResetLink($id: ID!) {\n    revokeResetLink(id: $id) {\n      id\n    }\n  }\n"): typeof import('./graphql').RevokeResetLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation EmailResetLink($token: String!) {\n    emailResetLink(token: $token) {\n      id\n    }\n  }\n"): typeof import('./graphql').EmailResetLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation CreateProject($name: String!, $description: String, $color: ProjectColor!, $prefix: String!) {\n    createProject(name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n"): typeof import('./graphql').CreateProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query SuggestedPrefix($name: String!) {\n    suggestedPrefix(name: $name)\n  }\n"): typeof import('./graphql').SuggestedPrefixDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeProject($id: ID!, $name: String, $description: String, $color: ProjectColor, $prefix: String) {\n    changeProject(id: $id, name: $name, description: $description, color: $color, prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n"): typeof import('./graphql').ChangeProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) { addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }"): typeof import('./graphql').AddProjectLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "mutation ChangeProjectLink($id: ID!, $url: String, $name: String) { changeProjectLink(id: $id, url: $url, name: $name) { id name url } }"): typeof import('./graphql').ChangeProjectLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "mutation RemoveProjectLink($id: ID!) { removeProjectLink(id: $id) { id } }"): typeof import('./graphql').RemoveProjectLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "mutation MoveProjectLink($id: ID!, $below: ID) { moveProjectLink(id: $id, below: $below) { id } }"): typeof import('./graphql').MoveProjectLinkDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeMyEmail($email: String!, $currentPassword: String!) {\n    changeMyEmail(email: $email, currentPassword: $currentPassword) {\n      name\n      email\n    }\n  }\n"): typeof import('./graphql').ChangeMyEmailDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeMyPassword($newPassword: String!, $currentPassword: String!) {\n    changeMyPassword(newPassword: $newPassword, currentPassword: $currentPassword) {\n      email\n    }\n  }\n"): typeof import('./graphql').ChangeMyPasswordDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeMyName($name: String!) {\n    changeMyName(name: $name) {\n      name\n      email\n    }\n  }\n"): typeof import('./graphql').ChangeMyNameDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Accounts {\n    accounts {\n      name\n      email\n      role\n    }\n  }\n"): typeof import('./graphql').AccountsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ArchiveProject($id: ID!) {\n    project: archiveProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n"): typeof import('./graphql').ArchiveProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation RestoreProject($id: ID!) {\n    project: restoreProject(id: $id) {\n      ...ProjectSettingsFields\n    }\n  }\n"): typeof import('./graphql').RestoreProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query CanEmailLinks {\n    canEmailLinks\n  }\n"): typeof import('./graphql').CanEmailLinksDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Invites {\n    invites {\n      id\n      note\n      role\n      expiresAt\n    }\n  }\n"): typeof import('./graphql').InvitesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeIssue($id: ID!, $status: ID, $priority: Priority, $assignee: String) {\n    changeIssue(id: $id, status: $status, priority: $priority, assignee: $assignee) {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n      status {\n        id\n        name\n        color\n        category\n      }\n    }\n  }\n"): typeof import('./graphql').ChangeIssueDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment IssueFields on Issue {\n    id\n    title\n    description\n    descriptionVersion\n    priority\n    canDelete\n    assignee {\n      name\n      email\n    }\n    status {\n      id\n      name\n      color\n      category\n    }\n  }\n"): typeof import('./graphql').IssueFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Issue($id: ID!) {\n    issue(id: $id) {\n      ...IssueFields\n    }\n  }\n"): typeof import('./graphql').IssueDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeIssueDescription($id: ID!, $description: String!, $descriptionVersion: Int!) {\n    changeIssue(id: $id, description: $description, descriptionVersion: $descriptionVersion) {\n      ...IssueFields\n    }\n  }\n"): typeof import('./graphql').ChangeIssueDescriptionDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment IssuePart on IssuePart {\n    issues {\n      id\n      title\n      priority\n      canDelete\n      assignee {\n        name\n        email\n      }\n    }\n    next\n  }\n"): typeof import('./graphql').IssuePartFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ProjectIssues($prefix: String!) {\n    project(prefix: $prefix) {\n      id\n      statuses {\n        id\n        name\n        category\n        color\n        issueCount\n        issues {\n          ...IssuePart\n        }\n      }\n    }\n  }\n"): typeof import('./graphql').ProjectIssuesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query MoreIssues($status: ID!, $after: String, $first: Int) {\n    status(id: $status) {\n      issueCount\n      issues(after: $after, first: $first) {\n        ...IssuePart\n      }\n    }\n  }\n"): typeof import('./graphql').MoreIssuesDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteIssue($id: ID!) {\n    deleteIssue(id: $id)\n  }\n"): typeof import('./graphql').DeleteIssueDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment ProjectFields on Project {\n    id\n    name\n    color\n    prefix\n    archivedAt\n    openIssueCount\n    links {\n      id\n      name\n      url\n    }\n  }\n"): typeof import('./graphql').ProjectFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Projects {\n    projects(includeArchived: true) {\n      ...ProjectFields\n    }\n  }\n"): typeof import('./graphql').ProjectsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query Project($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectFields\n    }\n  }\n"): typeof import('./graphql').ProjectDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  fragment ProjectSettingsFields on Project {\n    ...ProjectFields\n    description\n    hasIssues\n    statuses {\n      ...StatusFields\n    }\n  }\n"): typeof import('./graphql').ProjectSettingsFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ProjectSettings($prefix: String!) {\n    project(prefix: $prefix) {\n      ...ProjectSettingsFields\n    }\n  }\n"): typeof import('./graphql').ProjectSettingsDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ResetLinks {\n    resetLinks {\n      id\n      email\n      expiresAt\n    }\n  }\n"): typeof import('./graphql').ResetLinksDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  query ServerInfo {\n    server {\n      version\n      sourceUrl\n    }\n  }\n"): typeof import('./graphql').ServerInfoDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "fragment StatusFields on Status { id name category color isBacklog issueCount }"): typeof import('./graphql').StatusFieldsFragmentDoc;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation AddStatus($projectId: ID!, $category: StatusCategory!, $name: String!, $color: StatusColor) {\n    addStatus(projectId: $projectId, category: $category, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n"): typeof import('./graphql').AddStatusDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation ChangeStatus($id: ID!, $name: String, $color: StatusColor) {\n    changeStatus(id: $id, name: $name, color: $color) {\n      ...StatusFields\n    }\n  }\n"): typeof import('./graphql').ChangeStatusDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation MoveStatus($id: ID!, $below: ID) {\n    moveStatus(id: $id, below: $below) {\n      ...StatusFields\n    }\n  }\n"): typeof import('./graphql').MoveStatusDocument;
/**
 * The graphql function is used to parse GraphQL queries into a document that can be used by GraphQL clients.
 */
export function graphql(source: "\n  mutation DeleteStatus($id: ID!, $moveTo: ID, $expectedIssues: Int) {\n    deleteStatus(id: $id, moveTo: $moveTo, expectedIssues: $expectedIssues) {\n      ...StatusFields\n    }\n  }\n"): typeof import('./graphql').DeleteStatusDocument;


export function graphql(source: string) {
  return (documents as any)[source] ?? {};
}
