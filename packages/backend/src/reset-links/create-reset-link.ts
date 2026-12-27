// Prints a reset link for the account with an email, for when no admin can sign in:
//
//   docker compose exec app node packages/backend/src/reset-links/create-reset-link.ts ada@example.com
//
// It works whether or not the server is running. It never changes the database's tables, because an
// older server might still be using them.
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { DatabaseError } from 'pg';
import { readConfig } from '../config/config.ts';
import { openDatabase, requireConnection } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';
import { ExpectedError } from '../errors.ts';
import { createResetLinkOnServer } from './reset-links.ts';

try {
  await printResetLink(process.argv.slice(2));
} catch (error) {
  // These all have a message of our own.
  console.error(error instanceof Error ? error.message : describeError(error));
  process.exitCode = 1;
}

async function printResetLink([email, ...others]: string[]): Promise<void> {
  if (!email || others.length > 0) throw new Error('Give the email of one account, such as ada@example.com');
  const { databaseUrl, publicUrl } = readConfig(process.env);
  const database = openDatabase(databaseUrl);
  try {
    await requireConnection(database);
    const { resetLink, link } = await createResetLinkOnServer(database, publicUrl, email).catch(
      (error: unknown) => {
        throw new Error(explain(error));
      },
    );
    console.log(`This link sets a new password for ${resetLink.email}. It works once, for 24 hours:\n${link}`);
  } finally {
    await database.$client.end();
  }
}

function explain(error: unknown): string {
  if (error instanceof ExpectedError) return error.message;
  return isNotMigrated(error)
    ? "The database isn't ready for this version of Sisyphus. Start the server once, then try again."
    : describeError(error);
}

/** Whether a query failed because a table or column doesn't exist, by PostgreSQL's codes for these. */
function isNotMigrated(error: unknown): boolean {
  if (!(error instanceof DrizzleQueryError)) return false;
  const { cause } = error;
  return cause instanceof DatabaseError && ['42P01', '42703'].includes(cause.code ?? '');
}
