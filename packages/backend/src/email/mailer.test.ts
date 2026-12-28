import type { Socket } from 'node:net';
import type { Readable } from 'node:stream';
import { rootCertificates, setDefaultCACertificates } from 'node:tls';
import nodemailer from 'nodemailer';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { MAIL_SERVER_CERTIFICATE } from '../testing/mail-server-certificate.ts';
import { LOGIN, startMailServer, startRawServer } from '../testing/mail-server.ts';
import { createMailer } from './mailer.ts';

const TOKEN = 'bE0EuoXVw8kiV3Y3kHJcjpT-66-3a3OQmnSbMfJ5uoQ';
const LINK = `https://sisyphus.example.com/invite#${TOKEN}`;
const EMAIL = { to: 'grace@example.com', subject: 'Your invite', text: `Größe:\n\n${LINK}\n` };
const cleanup: (() => Promise<void>)[] = [];

const trust = (...certificates: string[]) => { setDefaultCACertificates([...rootCertificates, ...certificates]); };
beforeEach(() => { trust(MAIL_SERVER_CERTIFICATE); });
afterEach(async () => {
  trust();
  vi.restoreAllMocks();
  await Promise.all(cleanup.splice(0).map((close) => close()));
});

async function start(options?: Parameters<typeof startMailServer>[0]) {
  const server = await startMailServer(options);
  cleanup.push(server.close);
  return server;
}

async function failureOf(work: Promise<void>): Promise<string> {
  const error: unknown = await work.catch((reason: unknown) => reason);
  if (!(error instanceof Error)) throw new Error('It did not fail');
  // The log shows causes too.
  expect(error.cause).toBeUndefined();
  return error.message;
}

test('signs in and sends an email, all of it encrypted, with 15 seconds for each', async () => {
  const limits = vi.spyOn(AbortSignal, 'timeout');
  const { settings, emails, logins } = await start();
  const mailer = createMailer({ ...settings, login: LOGIN });
  await mailer.check();
  await mailer.send(EMAIL);
  expect(limits.mock.calls).toEqual([[15_000], [15_000]]);
  const login = { ...LOGIN, encrypted: true };
  expect(logins).toEqual([login, login]);
  expect(emails).toMatchObject([{ to: [EMAIL.to], encrypted: true }]);
  expect(emails[0]?.headers).toMatch(/^From: Sisyphus <sisyphus@example.com>\r\nTo: grace@example.com\r\nSubject: Your invite\r\n/);
  expect(emails[0]?.text.replaceAll('\r\n', '\n')).toContain(EMAIL.text);
});

test.each([
  [465, true, { secure: true, requireTLS: true, ignoreTLS: false }],
  [587, true, { secure: false, requireTLS: true, ignoreTLS: false }],
  [465, false, { secure: false, requireTLS: false, ignoreTLS: true }],
])('with port %i and encryption %j, sets %j', (port, encrypted, expected) => {
  const create = vi.spyOn(nodemailer, 'createTransport');
  createMailer({ host: 'smtp.example.com', port, from: LOGIN.user, encrypted });
  expect(create.mock.calls).toEqual([[expect.objectContaining(expected)]]);
  // The presets for well-known services don't all insist on encryption.
  expect(create.mock.calls[0]?.[0]).not.toHaveProperty('service');
});

test('with port 465, encrypts from the start and checks the certificate', async () => {
  const { settings, emails, logins } = await start({ secure: true });
  const create = nodemailer.createTransport.bind(nodemailer) as (options: object) => ReturnType<typeof nodemailer.createTransport>;
  // The test server can't count on getting port 465, so this swaps in its real port at the last moment.
  vi.spyOn(nodemailer, 'createTransport').mockImplementation((options) => create({ ...(options as object), port: settings.port }));
  const mailer = createMailer({ ...settings, port: 465, login: LOGIN });
  await mailer.check();
  await mailer.send(EMAIL);
  const login = { ...LOGIN, encrypted: true };
  expect(logins).toEqual([login, login]);
  expect(emails).toMatchObject([{ encrypted: true }]);

  trust();
  expect(await failureOf(mailer.check())).toMatch(/certificate/);
  expect(await failureOf(mailer.send(EMAIL))).toMatch(/certificate/);
  expect([emails, logins]).toMatchObject([{ length: 1 }, { length: 2 }]);
});

test.each(['', 'grace', 'grace@example.com, ada@example.com', 'Grace <grace@example.com>', 'grace@exämple.com'])(
  'refuses the recipient "%s" without connecting or repeating it',
  async (to) => {
    const { sockets, port, close } = await startRawServer(() => undefined);
    cleanup.push(close);
    const mailer = createMailer({ host: 'localhost', port, from: LOGIN.user, encrypted: false }, 300);
    expect(await failureOf(mailer.send({ ...EMAIL, to }))).toBe('the recipient must be one email address without a name');
    expect(sockets).toEqual([]);
  },
);

test('gives a server without encryption neither the login nor an email, unless encryption is off', async () => {
  const { settings, emails, logins } = await start({ hideSTARTTLS: true, disabledCommands: ['STARTTLS'], allowInsecureAuth: true });
  const mailer = createMailer({ ...settings, login: LOGIN });
  expect(await failureOf(mailer.check())).toMatch(/STARTTLS/);
  expect(await failureOf(mailer.send(EMAIL))).toMatch(/STARTTLS/);
  expect([emails, logins]).toEqual([[], []]);

  await createMailer({ ...settings, login: LOGIN, encrypted: false }).send(EMAIL);
  expect(logins).toEqual([{ ...LOGIN, encrypted: false }]);
  expect(emails).toMatchObject([{ encrypted: false }]);
});

test.each([
  ['nobody trusts', 'localhost', []],
  ['is for another name', '127.0.0.1', [MAIL_SERVER_CERTIFICATE]],
])('gives a server whose certificate %s neither the login nor an email', async (_, host, trusted) => {
  const { settings, emails, logins } = await start();
  trust(...trusted);
  const mailer = createMailer({ ...settings, host, login: LOGIN });
  expect(await failureOf(mailer.check())).toMatch(/certificate/);
  expect(await failureOf(mailer.send(EMAIL))).toMatch(/certificate/);
  expect([emails, logins]).toEqual([[], []]);
});

test('the reason of a failure leaves out the recipient, the link and its token, even if the mail server repeats them', async () => {
  const { settings } = await start({
    onRcptTo: ({ address }, _, done) => {
      done(new Error(`<${address.toUpperCase()}>: no mailbox\u001b for Grace,\r\n550 but a graceful one`));
    },
  });
  const refused = await failureOf(createMailer(settings).send(EMAIL));
  expect(refused).toMatch(/<\(hidden\)>: no mailbox for \(hidden\), 550 but a graceful one$/);

  const filter = await start({
    onData: (stream, _, done) => {
      stream.resume().on('end', () => {
        done(new Error(`blocked ${LINK} and ${TOKEN}`));
      });
    },
  });
  expect(await failureOf(createMailer(filter.settings).send(EMAIL))).toMatch(/blocked \(hidden\) and \(hidden\)$/);
});

test.each([
  [`Open ${LINK}.`, `blocked ${LINK} and ${TOKEN}`, 'blocked (hidden) and (hidden)'],
  [`Your invite (${LINK}), Grace`, `blocked ${LINK} and ${TOKEN}`, 'blocked (hidden) and (hidden)'],
  [`<${LINK}->`, `blocked ${LINK}- and ${TOKEN}-`, 'blocked (hidden) and (hidden)'],
  ['See https://sisyphus.example.com/# first', 'not today', 'not today'],
])('hides a link in the text %j also without what follows it', async (text, reason, expected) => {
  const { settings } = await start({
    onData: (stream, _, done) => { stream.resume().on('end', () => { done(new Error(reason)); }); },
  });
  const failure = await failureOf(createMailer(settings).send({ ...EMAIL, text }));
  expect(failure.endsWith(`450 ${expected}`), failure).toBe(true);
});

test('the reason of a failure leaves out the login, also the way it was sent', async () => {
  const [user, password] = [LOGIN.user, 'a (wrong) password$'];
  const encode = (text: string) => Buffer.from(text).toString('base64');
  const { settings } = await start({
    onAuth: (_, __, done) => {
      done(new Error(`no ${user}, ${password}, ${encode(`\0${user}\0${password}`)} or ${encode(password)} for sisyphus`));
    },
  });
  const mailer = createMailer({ ...settings, login: { user, password } });
  const expected = /^EAUTH: .*no \(hidden\), \(hidden\), \(hidden\) or \(hidden\) for \(hidden\)$/;
  expect(await failureOf(mailer.check())).toMatch(expected);
  expect(await failureOf(mailer.send(EMAIL))).toMatch(expected);
});

/** Sends the same again and again, for as long as the connection is open. Calls `onRepeat` from the second time on. */
const repeat = (socket: Socket, line: string, onRepeat: () => void) => {
  socket.write(line);
  const timer = setInterval(() => { socket.write(line); onRepeat(); }, 20);
  socket.on('close', () => { clearInterval(timer); });
};

// Each server calls `onReady` once it does what its name says. Only then does the mailer's time run out.
test.each<[string, (socket: Socket, onReady: () => void) => void, ('send' | 'check')[]]>([
  ['never answers', (socket, onReady) => { socket.resume().on('end', () => socket.end()); onReady(); }, ['send', 'check']],
  ['keeps sending a greeting', (socket, onReady) => { repeat(socket, '220-busy\r\n', onReady); }, ['send', 'check']],
  ['keeps sending half a greeting', (socket, onReady) => { repeat(socket, '2', onReady); }, ['send', 'check']],
  ['keeps answering the first command', (socket, onReady) => {
    socket.write('220 hello\r\n');
    socket.once('data', () => { repeat(socket, '250-busy\r\n', onReady); });
  }, ['send', 'check']],
  ['keeps answering the whole email', (socket, onReady) => {
    socket.write('220 hello\r\n');
    socket.on('data', (data) => {
      const text = data.toString();
      if (text.endsWith('\r\n.\r\n')) repeat(socket, '250-busy\r\n', onReady);
      else if (text.startsWith('DATA')) socket.write('354 go on\r\n');
      else if (/^(EHLO|MAIL|RCPT)/.test(text)) socket.write('250 fine\r\n'.repeat(text.trim().split('\r\n').length));
    });
  }, ['send']],
])('gives up on a mail server that %s, and closes the connection', async (_, onConnection, ways) => {
  let markReady = () => {};
  const { sockets, port, close } = await startRawServer((socket) => {
    onConnection(socket, () => { markReady(); });
  });
  cleanup.push(close);
  const startLimit = vi.spyOn(AbortSignal, 'timeout');
  const mailer = createMailer({ host: 'localhost', port, from: LOGIN.user, encrypted: false });
  for (const way of ways) {
    const ready = new Promise<void>((resolve) => { markReady = resolve; });
    const limit = new AbortController();
    startLimit.mockReturnValueOnce(limit.signal);
    const failure = failureOf(mailer[way](EMAIL));
    await ready;
    limit.abort();
    expect(await failure).toBe('it took too long');
    // The library closes the connection by itself after 5 seconds, so waiting longer would prove nothing.
    await vi.waitFor(() => { expect(sockets.at(-1)?.closed).toBe(true); }, 3000);
  }
  expect(sockets).toHaveLength(ways.length);
}, 10_000);

test('when Sisyphus stops, ends a check at once and an email after 2 seconds', async () => {
  const [onAuth, onData] = [vi.fn(), vi.fn((stream: Readable) => { stream.resume(); })];
  const { settings, countConnections } = await start({ onAuth, onData });
  const sender = createMailer(settings);
  const checker = createMailer({ ...settings, login: LOGIN });
  const sending = failureOf(sender.send(EMAIL));
  const checking = failureOf(checker.check());
  await vi.waitFor(() => { expect([onAuth.mock.calls.length, onData.mock.calls.length]).toEqual([1, 1]); });
  const begin = Date.now();
  sender.stop();
  checker.stop();
  expect(await checking).toBe('Sisyphus is stopping');
  expect(Date.now() - begin).toBeLessThan(1000);
  expect(await sending).toBe('Sisyphus is stopping');
  expect(Math.round((Date.now() - begin) / 1000)).toBe(2);
  await vi.waitFor(() => { expect(countConnections()).toBe(0); });
});

test('an email that the mail server accepts while Sisyphus stops still counts as sent', async () => {
  const { settings, emails } = await start();
  const mailer = createMailer(settings);
  const sending = mailer.send(EMAIL);
  mailer.stop();
  await sending;
  expect(emails).toHaveLength(1);
});
