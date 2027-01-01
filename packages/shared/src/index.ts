export { ACCOUNT_LIMITS, accountDetails, countCharacters, type AccountDetails } from './account-details.ts';
export { INVITE_LIMITS, inviteNote } from './invite-limits.ts';
export {
  cancellationReason,
  ISSUE_LIMITS,
  issueChanges,
  issueDetails,
  type IssueDetails,
} from './issue-details.ts';
export { isIssuePrefix, ISSUE_PREFIX_LIMITS } from './issue-prefix.ts';
export { ONE_LINE } from './one-line.ts';
export { PROJECT_LIMITS, projectChanges, projectDetails, type ProjectDetails } from './project-details.ts';
export { normalizeProjectLinkUrl, PROJECT_LINK_LIMITS, projectLinkChanges, projectLinkDetails, projectLinkHost, type ProjectLinkDetails } from './project-link-details.ts';
export { isSameStatusName, STATUS_LIMITS, statusChanges, statusDetails } from './status-details.ts';

/** The port the backend listens on, unless `PORT` says otherwise. */
export const DEFAULT_PORT = 3000;
