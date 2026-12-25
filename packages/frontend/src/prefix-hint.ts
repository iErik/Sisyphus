import { isIssuePrefix } from '@sisyphus/shared';

/** The text shown under the issue prefix field while someone types. */
export function prefixHint(prefix: string): string {
  return isIssuePrefix(prefix)
    ? `Issues are numbered ${prefix}-1, ${prefix}-2 and so on.`
    : 'Use only letters and numbers, starting with a letter.';
}
