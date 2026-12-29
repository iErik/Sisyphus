/** How many characters a project's issue prefix may have. */
export const ISSUE_PREFIX_LIMITS = { min: 2, max: 6 };
const { min, max } = ISSUE_PREFIX_LIMITS;
const ISSUE_PREFIX = new RegExp(`^[a-z][a-z0-9]{${(min - 1).toString()},${(max - 1).toString()}}$`, 'i');

/**
 * Whether a text can be a project's issue prefix, such as the "SIS" in SIS-12. Capitals don't matter
 * here, although prefixes are always stored in capitals.
 */
export function isIssuePrefix(text: string): boolean {
  return ISSUE_PREFIX.test(text);
}
