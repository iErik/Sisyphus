import { connect, type Socket } from 'node:net';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import type { MailSettings } from './mail-settings.ts';

export interface Email {
  /** One address, without a name. */
  to: string;
  subject: string;
  text: string;
}

/** Its errors are safe to log: they say why, without the login, the recipient or any link. */
export interface Mailer {
  /** Fails if the mail server hasn't accepted the email within 15 seconds. */
  send: (email: Email) => Promise<void>;
  /** Fails if the mail server can't be reached within that time, or refuses the login. */
  check: () => Promise<void>;
  /** Ends the check, and gives emails that are being sent 2 more seconds. */
  stop: () => void;
  /** Runs work that sends an email. The database stays open until it's done, even if nobody waits for it. */
  track: <T>(work: () => Promise<T>) => Promise<T>;
  /** Waits until all of that work is done. */
  idle: () => Promise<void>;
}

const TIME_LIMIT_MS = 15_000;
// Less than requests get when the server stops, so that whoever sends an email still gets an answer.
const STOP_GRACE_MS = 2000;
// The port where encryption starts at once. On any other, both sides first agree to encrypt.
const ENCRYPTED_PORT = 465;

type TakeSocket = (error: Error | null, options?: { connection: Socket }) => void;
type Destination = { host?: string | undefined; port?: string | number | undefined };

export function createMailer(settings: MailSettings, timeLimit = TIME_LIMIT_MS): Mailer {
  const { host, port, login, from, encrypted } = settings;
  const stopping = new AbortController();
  const stopped = new AbortController();
  const options = {
    host,
    port,
    secure: encrypted && port === ENCRYPTED_PORT,
    requireTLS: encrypted,
    ignoreTLS: !encrypted,
    ...(login && { auth: { user: login.user, pass: login.password } }),
    disableFileAccess: true,
    disableUrlAccess: true,
    connectionTimeout: timeLimit,
    greetingTimeout: timeLimit,
    socketTimeout: timeLimit,
    // Closes the connection at once. Otherwise a server that keeps sending would keep it open.
    socketCloseTimeout: 0,
  };
  const transport = nodemailer.createTransport(options);
  const unfinished = new Set<Promise<unknown>>();

  /** Runs `work`, and gives up after the time limit or when `stop` aborts. */
  const limit = async (
    stop: AbortSignal,
    email: Email | undefined,
    work: (signal: AbortSignal) => Promise<unknown>,
  ) => {
    const signal = AbortSignal.any([stop, AbortSignal.timeout(timeLimit)]);
    const reason = await work(signal).then(
      () => undefined,
      (error: unknown) => {
        if (stop.aborted) return 'Sisyphus is stopping';
        if (signal.aborted) return 'it took too long';
        return describe(error, login, email);
      },
    );
    // Without the library's error as the cause, because the log would show that too.
    if (reason) throw new Error(reason);
  };

  return {
    send: async (email) => {
      // The library may read anything else in unexpected ways, or very slowly.
      if (!z.email().safeParse(email.to).success) {
        throw new Error('the recipient must be one email address without a name');
      }
      await limit(stopped.signal, email, (signal) =>
        transport.sendMail({
          from: { name: 'Sisyphus', address: from },
          to: { name: '', address: email.to },
          subject: email.subject,
          text: email.text,
          // Keeps every line short, because mail servers can refuse long ones.
          textEncoding: 'quoted-printable',
          signal,
        }),
      );
    },
    check: () =>
      limit(stopping.signal, undefined, async (signal) => {
        // The library's check takes no signal, so this closes the connection instead.
        const sockets: Socket[] = [];
        const getSocket = (destination: Destination, done: TakeSocket) => {
          const socket = connect({ host: destination.host, port: Number(destination.port), signal });
          sockets.push(socket);
          socket.once('error', done).once('connect', () => {
            socket.off('error', done);
            done(null, { connection: socket });
          });
        };
        try {
          await nodemailer.createTransport({ ...options, getSocket }).verify();
        } finally {
          for (const socket of sockets) socket.destroy();
        }
      }),
    stop: () => {
      stopping.abort();
      setTimeout(() => {
        stopped.abort();
      }, STOP_GRACE_MS).unref();
    },
    track: async (work) => {
      const working = work();
      unfinished.add(working);
      try {
        return await working;
      } finally {
        unfinished.delete(working);
      }
    },
    idle: async () => {
      while (unfinished.size > 0) await Promise.allSettled(unfinished);
    },
  };
}

/** The reason on one line. Mail servers like to repeat what they got, so anything private is taken out. */
function describe(error: unknown, login: MailSettings['login'], email: Email | undefined): string {
  if (!(error instanceof Error)) return 'no reason given';
  const hidden: string[] = [];
  if (login) {
    const { user, password } = login;
    // The library sends them encoded.
    const sent = [user, password, `\0${user}\0${password}`].map((text) => Buffer.from(text).toString('base64'));
    hidden.push(user, password, ...sent);
  }
  if (email) {
    // Without the punctuation after a link, because a mail server may repeat only the link.
    const links = email.text.match(/\w+:\/\/\S*[\w/-]/g) ?? [];
    const tokens = links.flatMap((link) => link.match(/(?<=#)[\w-]+/g) ?? []);
    hidden.push(email.to, ...links, ...tokens);
  }
  // The longest first, because one can be part of another.
  const patterns = hidden.sort((a, b) => b.length - a.length).map(escapeRegExp);
  // What comes before the @ can be short, so only whole words count.
  for (const address of [login?.user, email?.to]) {
    const name = address?.split('@')[0];
    if (name) patterns.push(`(?<![a-z0-9])${escapeRegExp(name)}(?![a-z0-9])`);
  }
  const { code, message } = error as NodeJS.ErrnoException;
  const text = patterns.length > 0 ? message.replace(new RegExp(patterns.join('|'), 'gi'), '(hidden)') : message;
  return [code, text.replace(/[\s\p{Cc}]+/gu, ' ').slice(0, 500)].filter(Boolean).join(': ') || 'no reason given';
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
