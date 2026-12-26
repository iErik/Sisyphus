import { createHash, randomBytes } from 'node:crypto';

/**
 * Makes the secret part of a link that lets someone in. Store only the hash, so that nobody can build
 * the link again, not even with a copy of the database.
 */
export function createLinkToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  // A fast hash is enough: unlike a password, the token is far too random to guess.
  return { token, tokenHash: createHash('sha256').update(token).digest('hex') };
}
