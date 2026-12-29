import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { parseEnv } from 'node:util';
import { DEFAULT_PORT } from '@sisyphus/shared';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Reads .env the way Node does for the backend, so that both always use the same port.
const envFile = new URL('../../.env', import.meta.url);
const settings = existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {};
const port = process.env.PORT ?? settings.PORT ?? DEFAULT_PORT;
const backend = `http://localhost:${port}`;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Vite would put small files, such as fonts, into the stylesheet, where the server's security policy
  // blocks them.
  build: { assetsInlineLimit: 0 },
  server: {
    // The backend only trusts this address, so don't move to another port when it's taken.
    port: 5173,
    strictPort: true,
    // The browser only talks to Vite. List every path that the backend answers here. They match
    // whatever starts with them, so the last slash keeps pages such as /authors out.
    proxy: { '/graphql': { target: backend }, '/auth/': { target: backend } },
  },
  test: { environment: 'jsdom' },
});
