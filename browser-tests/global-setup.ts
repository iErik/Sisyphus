import { rm } from 'node:fs/promises';
import process from 'node:process';
import { build } from 'vite';
import { FRONTEND_DIR, WEB_UI_DIR } from './serve-web-ui.ts';

/** Builds the web UI once for the whole run, and returns what to do at the end of it. */
export default async function setUp(): Promise<() => Promise<void>> {
  // Playwright only cleans up after Ctrl+C, and other ways to stop it would leave databases behind.
  // It gives up at a second Ctrl+C, so pass on one, even if pnpm repeats the signal.
  let isStopping = false;
  const stop = () => {
    if (!isStopping) process.kill(process.pid, 'SIGINT');
    isStopping = true;
  };
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);

  await build({ root: FRONTEND_DIR, logLevel: 'warn', build: { outDir: WEB_UI_DIR, emptyOutDir: true } });
  return () => rm(WEB_UI_DIR, { recursive: true, force: true });
}
