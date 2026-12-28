import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo, Server as NetServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { getRequestListener } from '@hono/node-server';
import type { GraphQLSchema } from 'graphql';
import { createApp } from './app.ts';
import type { Config } from './config/config.ts';
import { applyMigrations, openDatabase, requireConnection } from './database/database.ts';
import { describeError } from './database/describe-error.ts';
import { createMailer } from './email/mailer.ts';
import { schema as publicSchema } from './graphql/schema.ts';
import { browserOrigins } from './origins/origins.ts';
import { checkWebUi } from './web-ui/web-ui-routes.ts';

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));

// How long requests get to finish once the server is told to stop.
const SHUTDOWN_GRACE_MS = 3000;

export interface Server {
  /**
   * Where it listens. With port 0 in the settings, the system picks a free one. `readConfig` refuses
   * 0 in development, where the server has to know its own address before it listens.
   */
  port: number;
  /** Stops accepting requests, then disconnects. Calling it again waits for the same shutdown. */
  close: () => Promise<void>;
}

interface ServerOptions {
  migrationsFolder?: string;
  schema?: GraphQLSchema;
  /** Something that already listens, to take over instead of opening the port in the settings. */
  listener?: NetServer;
}

/** Prepares the database, then starts accepting requests. */
export async function startServer(
  config: Config,
  { migrationsFolder = MIGRATIONS_FOLDER, schema = publicSchema, listener }: ServerOptions = {},
): Promise<Server> {
  if (config.webUiFolder) checkWebUi(config.webUiFolder);
  const database = openDatabase(config.databaseUrl);
  try {
    await requireConnection(database);
    await applyMigrations(database, migrationsFolder, config).catch((error: unknown) => {
      throw new Error("Can't apply the database migrations", { cause: error });
    });

    const stopping = new AbortController();
    const mailer = config.mail && createMailer(config.mail);
    const app = createApp({
      database,
      schema,
      queryEditor: config.isDevelopment,
      stopping: stopping.signal,
      browserOrigins: browserOrigins(config),
      webUiFolder: config.webUiFolder,
      mailer,
      sourceUrl: config.sourceUrl,
      auth: {
        publicUrl: config.publicUrl,
        authSecret: config.authSecret,
        trustedProxies: config.trustedProxies,
      },
    });
    const handleRequest = getRequestListener(app.fetch);
    const server = createServer((request, response) => void handleRequest(request, response));
    server.listen(listener ?? config.port);
    await once(server, 'listening');

    // Nothing waits for this, because Sisyphus works without email.
    void mailer?.check().catch((error: unknown) => {
      if (stopping.signal.aborted) return;
      console.warn(`Can't send email: ${error instanceof Error ? error.message : describeError(error)}`);
    });

    const shutDown = async () => {
      const cutOff = setTimeout(() => {
        server.closeAllConnections();
      }, SHUTDOWN_GRACE_MS);
      // A connection stays open for a while after its last response, in case there's another request.
      const closeIdle = setInterval(() => {
        server.closeIdleConnections();
      }, 50);
      server.close();
      stopping.abort();
      mailer?.stop();
      await once(server, 'close');
      clearTimeout(cutOff);
      clearInterval(closeIdle);
      // Even without a connection left, an email may still have to note in the database how it ended.
      await mailer?.idle();
      await database.$client.end();
    };
    let closing: Promise<void> | undefined;
    const { port } = server.address() as AddressInfo;
    return { port, close: () => (closing ??= shutDown()) };
  } catch (error) {
    await database.$client.end();
    throw error;
  }
}
