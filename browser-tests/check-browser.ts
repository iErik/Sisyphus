import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import process from 'node:process';

/** Stops the run if the browser from the Nix flake is missing or made for another Playwright. */
export function checkBrowser(): void {
  const folder = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const expected = process.env.PLAYWRIGHT_BROWSERS_VERSION;
  const { version } = createRequire(import.meta.url)('@playwright/test/package.json') as {
    version: string;
  };
  // Comes first, because another version can also keep its browser under another name.
  if (expected && version !== expected) {
    throw new Error(
      `The browser in the Nix dev shell is for Playwright ${expected}, but @playwright/test is ` +
        `${version}. Set @playwright/test to "${expected}" in package.json and run \`pnpm install\`. ` +
        "If they already match, reload the shell.",
    );
  }

  const hasBrowser =
    folder &&
    existsSync(folder) &&
    readdirSync(folder).some((name) => name.startsWith('chromium_headless_shell-'));
  if (!hasBrowser || !expected) {
    throw new Error(
      "Can't find the browser for these tests. The Nix dev shell provides it, so run them inside " +
        'the shell: `nix develop -c pnpm test:browser`. Never install one with Playwright.',
    );
  }
}
