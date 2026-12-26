import { test as base } from '@playwright/test';
import { readConfig } from '../packages/backend/src/config/config.ts';
import { startServer } from '../packages/backend/src/server.ts';
import { newTestDatabase } from '../packages/backend/src/testing/new-test-database.ts';
import { serveWebUi } from './serve-web-ui.ts';

/** Gives every test a new Sisyphus: an empty database, a server and the built web UI. */
export const test = base.extend<{ authSecret: string }>({
  authSecret: ['a-secret-that-only-these-tests-use', { option: true }],
  baseURL: async ({ authSecret }, use) => {
    // Undoes everything in reverse order, also when a later step fails.
    await using cleanup = new AsyncDisposableStack();

    const database = newTestDatabase();
    cleanup.defer(database.drop);
    await database.create();

    const webUi = await serveWebUi();
    cleanup.defer(webUi.close);

    const config = readConfig({
      DATABASE_URL: database.url,
      PUBLIC_URL: webUi.address,
      AUTH_SECRET: authSecret,
    });
    const server = await startServer({ ...config, port: 0 });
    cleanup.defer(server.close);
    webUi.connect(server);

    await use(webUi.address);
  },
});
