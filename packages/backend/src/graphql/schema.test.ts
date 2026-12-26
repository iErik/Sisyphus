import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { SCHEMA_FILE, schemaText } from './schema.ts';

test('the committed schema file is up to date', async () => {
  const committed = await readFile(SCHEMA_FILE, 'utf8');
  expect(committed, 'Run `pnpm schema:generate` and commit the result').toBe(schemaText);
});
