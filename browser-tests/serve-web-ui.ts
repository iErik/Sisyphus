import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';

export const FRONTEND = fileURLToPath(new URL('../packages/frontend', import.meta.url));
export const WEB_UI = fileURLToPath(new URL('dist', import.meta.url));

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
  const proxy = { target: '' };
  const listeners = process.listeners('SIGTERM');
  const web = await preview({
    root: FRONTEND,
    logLevel: 'error',
    build: { outDir: WEB_UI },
    preview: { host: '127.0.0.1', port: 0, proxy: { '/graphql': proxy, '/auth/': proxy } },
  });
  // Vite ends the process at this signal, which would skip the cleanup. See global-setup.ts.
  for (const listener of process.listeners('SIGTERM')) {
    if (!listeners.includes(listener)) process.off('SIGTERM', listener);
  }

  const localAddress = (port: number) => `http://127.0.0.1:${port.toString()}`;
  return {
    address: localAddress((web.httpServer.address() as AddressInfo).port),
    connect: ({ port }) => {
      proxy.target = localAddress(port);
    },
    close: () => web.close(),
  };
}
