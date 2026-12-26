import { DrizzleQueryError } from 'drizzle-orm/errors';

/**
 * Describes an error for the log. Drizzle's errors hold the values of the failed query, which can be
 * session tokens or password hashes, so only PostgreSQL's own message is kept.
 */
export function describeError(error: unknown): string {
  if (error instanceof DrizzleQueryError) {
    return `A query failed: ${error.cause?.message ?? 'no reason given'}`;
  }
  if (typeof error === 'string') return withoutQuery(error);
  // Anything else could hold anything, so it only says what it is.
  if (!(error instanceof Error)) return `(${typeof error})`;
  // Some libraries remove the stack.
  const text = withoutQuery(error.stack || `${error.name}: ${error.message}`);
  return error.cause === undefined ? text : `${text}\nCaused by: ${describeError(error.cause)}`;
}

/** Libraries sometimes copy the message of Drizzle's error into their own. */
function withoutQuery(text: string): string {
  return text.replace(/Failed query:.*/s, 'A query failed');
}
