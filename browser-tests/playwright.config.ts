import process from 'node:process';
import { defineConfig } from '@playwright/test';
import { checkBrowser } from './check-browser.ts';

checkBrowser();
// Only the browser gets these fonts, so that other programs in the dev shell keep their own.
if (process.env.PLAYWRIGHT_FONTS) process.env.FONTCONFIG_FILE = process.env.PLAYWRIGHT_FONTS;

export default defineConfig({
  globalSetup: './global-setup.ts',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    // A name that browsers don't trust, for testing what they leave out on plain HTTP pages.
    launchOptions: { args: ['--host-resolver-rules=MAP sisyphus.test 127.0.0.1'] },
  },
});
