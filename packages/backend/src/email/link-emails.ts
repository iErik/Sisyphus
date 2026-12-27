import { randomUUID } from 'node:crypto';
import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { and, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Account } from '../accounts/accounts.ts';
import { accounts } from '../accounts/accounts-tables.ts';
import { buildLink } from '../accounts/link-tokens.ts';
import { requireAdmin } from '../accounts/permissions.ts';
import type { Database, Transaction } from '../database/database.ts';
import { ExpectedError } from '../errors.ts';
import { findOpenInvite, type Invite } from '../invites/invites.ts';
import { readInput } from '../read-input.ts';
import { findOpenResetLink, type ResetLink } from '../reset-links/reset-links.ts';
import { linkEmails } from './link-emails-tables.ts';
import type { Email, Mailer } from './mailer.ts';

const EMAILS_PER_HOUR = 20;
const HOUR = 60 * 60 * 1000;
// A server that crashes while it sends an email can't say so. After this, the link can be emailed again.
// It has to be longer than the mailer's time limit.
const TRY_LIFETIME = 60 * 1000;

const recipient = z.object({ email: z.email().max(ACCOUNT_LIMITS.email.max) });
const RECIPIENT_RULES = { email: 'Enter one email address, such as ana@example.com.' };

/** What sending a link needs from the server. */
export interface Sender {
  database: Database;
  publicUrl: string;
  mailer: Mailer | undefined;
}

/** Whether the server has settings for sending email. */
export function canEmailLinks(mailer: Mailer | undefined, asker: Account | undefined): boolean {
  requireAdmin(asker);
  return mailer !== undefined;
}

/** Emails an open invite to any address. Whoever asks needs its token, because it isn't stored. */
export async function emailInvite(
  sender: Sender,
  asker: Account | undefined,
  { token, ...input }: { token: string; email: string },
): Promise<Invite> {
  const admin = requireAdmin(asker);
  const mailer = requireMailer(sender.mailer);
  const { email } = readInput(recipient, RECIPIENT_RULES, input);
  return sendOnce(sender.database, mailer, admin, {
    name: 'Invite',
    key: 'inviteId',
    find: (transaction) => findOpenInvite(transaction, token, true),
    write: ({ expiresAt }) => ({
      to: email,
      subject: 'Your invite to Sisyphus',
      text: [
        `${admin.name} invited you to Sisyphus, an issue tracker.`,
        `Open this link to create your account:\n${buildLink(sender.publicUrl, 'invite', token)}`,
        `The link works once, until ${formatTime(expiresAt)}.`,
        "If you didn't expect this email, you can ignore it.",
      ].join('\n\n'),
    }),
  });
}

/** Emails an open reset link to the address of its account, and to no other. */
export async function emailResetLink(
  sender: Sender,
  asker: Account | undefined,
  token: string,
): Promise<ResetLink> {
  const admin = requireAdmin(asker);
  const mailer = requireMailer(sender.mailer);
  return sendOnce(sender.database, mailer, admin, {
    name: 'Reset link',
    key: 'resetLinkId',
    find: (transaction) => findOpenResetLink(transaction, token, true),
    write: ({ email, expiresAt }) => ({
      to: email,
      subject: 'Set a new password for Sisyphus',
      text: [
        `${admin.name} sent you a link to set a new password for Sisyphus.`,
        `Open it here:\n${buildLink(sender.publicUrl, 'reset', token)}`,
        `The link works once, until ${formatTime(expiresAt)}. Your old password works until you set a new one.`,
        "If you didn't expect this email, you can ignore it.",
      ].join('\n\n'),
    }),
  });
}

function requireMailer(mailer: Mailer | undefined): Mailer {
  if (mailer) return mailer;
  throw new ExpectedError('EMAIL_NOT_SET_UP', "This server isn't set up to send email.");
}

interface LinkKind<Link> {
  /** For the log. */
  name: string;
  /** The column that has its ID. */
  key: 'inviteId' | 'resetLinkId';
  /** Gives the link if it still works, or says why it doesn't. Keeps it that way until the end. */
  find: (transaction: Transaction) => Promise<Link>;
  write: (link: Link) => Email;
}

/** Emails a link, unless that happened before. Nothing is locked while the mail server answers. */
function sendOnce<Link extends { id: string }>(
  database: Database,
  mailer: Mailer,
  admin: Account,
  kind: LinkKind<Link>,
): Promise<Link> {
  return mailer.track(async () => {
    const { tryId, link } = await startTry(database, admin, kind);
    const isThisTry = eq(linkEmails.id, tryId);
    const reason = await mailer.send(kind.write(link)).then(
      () => undefined,
      // The mailer keeps everything private out of its messages.
      (error: unknown) => (error instanceof Error ? error.message : 'no reason given'),
    );
    if (reason !== undefined) {
      console.error(`${kind.name} ${link.id} could not be emailed by account ${admin.id}: ${reason}`);
      await database.delete(linkEmails).where(isThisTry);
      throw new ExpectedError(
        'EMAIL_FAILED',
        "The email couldn't be sent. Try again, or copy the link and share it yourself.",
      );
    }
    console.log(`${kind.name} ${link.id} was emailed by account ${admin.id}.`);
    await database.update(linkEmails).set({ sentAt: new Date() }).where(isThisTry);
    return link;
  });
}

/** Notes that a link is being emailed, so that nobody else does. Refuses if it can't be. */
function startTry<Link extends { id: string }>(
  database: Database,
  admin: Account,
  { key, find }: LinkKind<Link>,
): Promise<{ tryId: string; link: Link }> {
  return database.transaction(
    async (transaction) => {
      // Makes the admin's other emails wait, or many at once could all count as the last one allowed.
      // It comes first, because changing an email or password also locks the account before the link.
      await transaction
        .select({ id: accounts.id })
        .from(accounts)
        .where(eq(accounts.id, admin.id))
        .for('no key update');
      // Only after waiting, because the link or its account's address may have changed meanwhile.
      const link = await find(transaction);
      const now = Date.now();
      const abandoned = new Date(now - TRY_LIFETIME);
      const start = { id: randomUUID(), sentBy: admin.id, startedAt: new Date(now) };
      const { rowCount } = await transaction
        .insert(linkEmails)
        .values({ ...start, [key]: link.id })
        .onConflictDoUpdate({
          target: linkEmails[key],
          set: start,
          setWhere: and(isNull(linkEmails.sentAt), lte(linkEmails.startedAt, abandoned)),
        });
      if (rowCount !== 1) {
        throw new ExpectedError(
          'LINK_ALREADY_EMAILED',
          'This link has already been emailed, or is being emailed right now.',
        );
      }
      const { sentBy, sentAt, startedAt } = linkEmails;
      const isRecent = gt(startedAt, new Date(now - HOUR));
      const isSentOrSending = or(isNotNull(sentAt), gt(startedAt, abandoned));
      const count = await transaction.$count(linkEmails, and(eq(sentBy, admin.id), isRecent, isSentOrSending));
      // This one is counted too, and refusing it takes it back.
      if (count > EMAILS_PER_HOUR) {
        throw new ExpectedError(
          'TOO_MANY_EMAILS',
          `You can send ${EMAILS_PER_HOUR.toString()} emails an hour. Try again later, or copy the link ` +
            'and share it yourself.',
        );
      }
      return { tryId: start.id, link };
    },
    // Whoever waited has to see what the one before them saved.
    { isolationLevel: 'read committed' },
  );
}

function formatTime(date: Date): string {
  const text = date.toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });
  return `${text} UTC`;
}
