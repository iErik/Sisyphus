import { DrizzleQueryError } from 'drizzle-orm/errors';

/**
 * Describes an error for the log. Drizzle's errors hold the values of the failed query, which can be
 * session tokens or password hashes, so only PostgreSQL's own message is kept.
 */
export function describeError(error: unknown): string {
  return describe(error, new Set());
}

/** Skips the errors in `seen`, because an error can be its own cause. */
function describe(error: unknown, seen: Set<unknown>): string {
  seen.add(error);
  if (error instanceof DrizzleQueryError) return `A query failed: ${reasonFor(error)}`;
  if (typeof error === 'string') return withoutQuery(error);
  // Anything else could hold anything, so it only says what it is.
  if (!(error instanceof Error)) return `(${typeof error})`;
  // Some libraries remove the stack.
  const lines = [withoutQuery(error.stack || `${error.name}: ${error.message}`)];
  for (const cause of [error.cause, ...innerErrors(error)]) {
    if (cause == null || seen.has(cause)) continue;
    lines.push(`Caused by: ${describe(cause, seen)}`);
  }
  return lines.join('\n');
}

function reasonFor({ cause }: DrizzleQueryError): string {
  if (!cause) return 'no reason given';
  const inner = innerErrors(cause).map((error) => (error instanceof Error ? error.message : ''));
  return [cause.message, ...inner].filter(Boolean).map(withoutQuery).join('; ') || 'no reason given';
}

/**
 * When a server has several addresses and none answers, Node gives one error for each, inside an
 * error without a message.
 */
function innerErrors(error: Error): unknown[] {
  return error instanceof AggregateError ? error.errors : [];
}

/** Libraries sometimes copy the message of Drizzle's error into their own. */
function withoutQuery(text: string): string {
  return text.replace(/Failed query:.*/s, 'A query failed');
}
