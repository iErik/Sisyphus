import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { expect, test as base } from '@playwright/test';
import { readConfig } from '../packages/backend/src/config/config.ts';
import { startServer } from '../packages/backend/src/server.ts';
import { AUTH_SETTINGS } from '../packages/backend/src/testing/auth-settings.ts';
import { newTestDatabase } from '../packages/backend/src/testing/new-test-database.ts';
import { WEB_UI_DIR } from './global-setup.ts';

/** Gives every test a new Sisyphus: an empty database, and a server with the built web UI. */
export const test = base.extend<{
  hostname: string;
  sourceUrl: string;
  mailSettings: Record<string, string>;
}>({
  /** The name in the server's address. Without HTTPS, browsers trust only names such as `127.0.0.1`. */
  hostname: ['127.0.0.1', { option: true }],
  /** Where the link to the source code leads. Nothing answers there, so no test opens the real one. */
  sourceUrl: ['http://source.invalid/', { option: true }],
  /** The settings that start with `SMTP_`. Without them, the server can't send email. */
  mailSettings: [{}, { option: true }],
  baseURL: async ({ hostname, sourceUrl, mailSettings }, use) => {
    // Undoes everything in reverse order, also when a later step fails.
    await using cleanup = new AsyncDisposableStack();

    const database = newTestDatabase();
    await database.create();
    cleanup.defer(database.drop);

    // The server has to know its address before it starts. Finding a free port and opening it later
    // would let another program take it in between, so this keeps it open and hands it over.
    const listener = createServer().listen(0);
    cleanup.defer(() => void listener.close());
    await once(listener, 'listening');
    const address = `http://${hostname}:${(listener.address() as AddressInfo).port.toString()}`;

    const config = readConfig({
      DATABASE_URL: database.url,
      PUBLIC_URL: address,
      AUTH_SECRET: AUTH_SETTINGS.authSecret,
      SOURCE_URL: sourceUrl,
      WEB_UI_FOLDER: WEB_UI_DIR,
      ...mailSettings,
    });
    const server = await startServer(config, { listener });
    cleanup.defer(server.close);

    await use(address);
  },
  /** Also fails a test when the server's security policy blocks something on the page. */
  page: async ({ page }, use) => {
    const blocked: string[] = [];
    page.on('console', (message) => {
      if (message.text().includes('Content Security Policy')) blocked.push(message.text());
    });
    await use(page);
    expect(blocked).toEqual([]);
  },
});
