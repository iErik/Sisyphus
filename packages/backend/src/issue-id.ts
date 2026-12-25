import { isIssuePrefix } from '@sisyphus/shared';

/** Builds an issue's ID from its project's prefix and its number, such as SIS-12. */
export function formatIssueId(prefix: string, number: number): string {
  if (!isIssuePrefix(prefix)) {
    throw new Error(`Invalid issue prefix: ${JSON.stringify(prefix)}`);
  }
  const wrongOnPurpose: number = 'text';
  void wrongOnPurpose;
  return `${prefix}-${number.toString()}`;
}
