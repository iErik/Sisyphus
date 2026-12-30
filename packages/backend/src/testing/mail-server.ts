import { once } from 'node:events';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { text } from 'node:stream/consumers';
import { SMTPServer, type SMTPServerOptions } from 'smtp-server';
import type { MailSettings } from '../email/mail-settings.ts';
import { MAIL_SERVER_CERTIFICATE, MAIL_SERVER_KEY } from './mail-server-certificate.ts';

interface ReceivedEmail {
  to: string[];
  /** Its headers, as they were sent. */
  headers: string;
  /** Its text, put back together from the short lines that it was sent in. */
  text: string;
  encrypted: boolean;
}

/** The only login that the mail server accepts. */
export const LOGIN = { user: 'sisyphus@example.com', password: 'the password of the mail server' };

/** A mail server on this machine that keeps what it gets, and never passes it on. */
export async function startMailServer(options: SMTPServerOptions = {}) {
  const emails: ReceivedEmail[] = [];
  const logins: { user: unknown; password: unknown; encrypted: boolean }[] = [];
  const server = new SMTPServer({
    key: MAIL_SERVER_KEY,
    cert: MAIL_SERVER_CERTIFICATE,
    authOptional: true,
    disableReverseLookup: true,
    onAuth: ({ username: user, password }, { secure }, done) => {
      logins.push({ user, password, encrypted: secure });
      if (user === LOGIN.user && password === LOGIN.password) done(null, { user });
      else done(new Error('Wrong login'));
    },
    onData: (stream, { envelope, secure }, done) => {
      void text(stream).then((raw) => {
        const to = envelope.rcptTo.map(({ address }) => address);
        emails.push({ to, ...readEmail(raw), encrypted: secure });
        done();
      });
    },
    ...options,
  });
  // Clients that hang up are part of the tests.
  server.on('error', () => undefined);
  // On every address, for a test that connects to 127.0.0.1 instead of localhost.
  const listener = server.listen(0);
  await once(listener, 'listening');
  const { port } = listener.address() as AddressInfo;
  const settings: MailSettings = { host: 'localhost', port, from: 'sisyphus@example.com', encrypted: true };
  return {
    settings,
    emails,
    logins,
    countConnections: () => server.connections.size,
    close: async () => {
      server.close();
      await once(listener, 'close');
    },
  };
}

function readEmail(raw: string): Pick<ReceivedEmail, 'headers' | 'text'> {
  const end = raw.indexOf('\r\n\r\n');
  const bytes = raw
    .slice(end + 4)
    .replace(/=\r\n/g, '')
    .replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return { headers: raw.slice(0, end), text: Buffer.from(bytes, 'latin1').toString() };
}

/** A server that leaves each connection to `onConnection`, for playing a mail server that misbehaves. */
export async function startRawServer(onConnection: (socket: Socket) => void) {
  const sockets: Socket[] = [];
  // Connections that the client only half closes stay open, so that a test can tell the difference.
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    sockets.push(socket);
    socket.on('error', () => undefined);
    onConnection(socket);
  });
  // On every address, because `localhost` can mean only the IPv6 one, and the mailer also uses the IPv4 one.
  server.listen(0);
  await once(server, 'listening');
  return {
    sockets,
    port: (server.address() as AddressInfo).port,
    close: async () => {
      for (const socket of sockets) socket.destroy();
      server.close();
      await once(server, 'close');
    },
  };
}
