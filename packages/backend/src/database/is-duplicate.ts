import { DrizzleQueryError } from 'drizzle-orm/errors';
import pg from 'pg';

/** Whether PostgreSQL refused something because it already exists. */
export function isDuplicate(error: unknown): boolean {
  const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
  return cause instanceof pg.DatabaseError && cause.code === '23505';
}
