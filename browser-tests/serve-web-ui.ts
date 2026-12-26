import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { preview, resolveConfig } from 'vite';

export const FRONTEND_DIR = fileURLToPath(new URL('../packages/frontend', import.meta.url));
export const WEB_UI_DIR = fileURLToPath(new URL('dist', import.meta.url));

export interface WebUi {
  address: string;
  /** Passes API requests on to a server. It can start later, because it has to know `address`. */
  connect: (server: { port: number }) => void;
  close: () => Promise<void>;
}

/**
 * Serves the built web UI on a free port. The Sisyphus server doesn't do that itself yet. Once it
 * does, delete this file and open the server's own address.
 */
export async function serveWebUi(): Promise<WebUi> {
  // Passes on the same paths as in development, to a server that `connect` fills in.
  const backend = { target: '' };
  const { server } = await resolveConfig({ root: FRONTEND_DIR }, 'serve');
  const paths = Object.keys(server.proxy ?? {});
  const proxy = Object.fromEntries(paths.map((path) => [path, backend]));
  const listeners = process.listeners('SIGTERM');
  const web = await preview({
    root: FRONTEND_DIR,
    logLevel: 'error',
    build: { outDir: WEB_UI_DIR },
    preview: { host: '127.0.0.1', port: 0, proxy },
  });
  // Vite ends the process at this signal, which would skip the cleanup. See global-setup.ts.
  for (const listener of process.listeners('SIGTERM')) {
    if (!listeners.includes(listener)) process.off('SIGTERM', listener);
  }

  const localAddress = (port: number) => `http://127.0.0.1:${port.toString()}`;
  return {
    address: localAddress((web.httpServer.address() as AddressInfo).port),
    connect: ({ port }) => {
      backend.target = localAddress(port);
    },
    close: () => web.close(),
  };
}
