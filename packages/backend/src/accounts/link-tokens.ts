import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ExpectedError } from '../errors.ts';

/** The page that a link opens, which is also its path. */
type LinkPage = 'invite' | 'reset';

/**
 * Makes a link with a secret token that lets someone in. Store only the hash, so that nobody can build
 * the link again, not even with a copy of the database.
 */
export function createSecretLink(publicUrl: string, page: LinkPage): { link: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { link: buildLink(publicUrl, page, token), tokenHash: hashLinkToken(token) };
}

/** Browsers keep what follows a `#` to themselves, so the token stays out of the logs of servers. */
export function buildLink(publicUrl: string, page: LinkPage, token: string): string {
  return `${publicUrl}/${page}#${token}`;
}

/** A fast hash is enough: unlike a password, the token is far too random to guess. */
export function hashLinkToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Reads the token of a link. Anything else becomes a token that no link has. */
export function readLinkToken(input: unknown): string {
  return z.object({ token: z.string() }).safeParse(input).data?.token ?? '';
}

interface StoredLink {
  usedAt: Date | null;
  revokedAt: Date | null;
  expiresAt: Date;
}

/** Gives a link if it still works. Otherwise says why not, with a code such as `INVITE_USED`. */
export function requireOpenLink<Link extends StoredLink>(
  link: Link | undefined,
  kind: 'INVITE' | 'RESET_LINK',
  messages: Record<'UNKNOWN' | 'USED' | 'REVOKED' | 'EXPIRED', string>,
): Link {
  const refusal = (reason: keyof typeof messages) =>
    new ExpectedError(`${kind}_${reason}`, messages[reason]);
  if (!link) throw refusal('UNKNOWN');
  if (link.usedAt) throw refusal('USED');
  if (link.revokedAt) throw refusal('REVOKED');
  if (link.expiresAt <= new Date()) throw refusal('EXPIRED');
  return link;
}
