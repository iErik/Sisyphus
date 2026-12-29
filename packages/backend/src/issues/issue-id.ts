import { isIssuePrefix } from '@sisyphus/shared';

/** Builds an issue's ID from its project's prefix and its number, such as SIS-12. */
export function formatIssueId(prefix: string, number: number): string {
  if (!isIssuePrefix(prefix)) {
    throw new Error(`Invalid issue prefix: ${JSON.stringify(prefix)}`);
  }
  return `${prefix}-${number.toString()}`;
}

/** The prefix and number in an ID, in capitals or not. Nothing if no issue can have this ID. */
export function parseIssueId(id: string): { prefix: string; number: number } | undefined {
  // More digits than this wouldn't fit in the database.
  const [, prefix = '', number = ''] = /^([^-]+)-([1-9]\d{0,8})$/.exec(id) ?? [];
  return isIssuePrefix(prefix) ? { prefix: prefix.toUpperCase(), number: Number(number) } : undefined;
}
