// @vitest-environment node
import { readdir, readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { URL } from 'node:url';
import { generate } from '@graphql-codegen/cli';
import { expect, test } from 'vitest';
import config from './codegen.config.js';

const OUTPUT = new URL('src/graphql/', import.meta.url);

test('the generated query code is up to date', async () => {
  const files = await generate({ ...config, silent: true }, false);
  const generated = Object.fromEntries(files.map(({ filename, content }) => [basename(filename), content]));
  const committed = {};
  for (const name of await readdir(OUTPUT)) {
    committed[name] = await readFile(new URL(name, OUTPUT), 'utf8');
  }
  expect(committed, 'Run `pnpm queries:generate` and commit the result').toEqual(generated);
});
