import { createHash, randomBytes } from 'node:crypto';

/**
 * Makes a link with a secret token that lets someone in. Store only the hash, so that nobody can build
 * the link again, not even with a copy of the database.
 */
export function createSecretLink(publicUrl: string, path: string): { link: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  // Browsers keep what follows a `#` to themselves, so the token stays out of the logs of servers.
  return { link: `${publicUrl}${path}#${token}`, tokenHash: hashLinkToken(token) };
}

/** A fast hash is enough: unlike a password, the token is far too random to guess. */
export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
