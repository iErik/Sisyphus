import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

/** Drizzle's list of migrations, relative to their folder. */
export const INDEX_FILE = 'meta/_journal.json';

// The other fields are kept too, so that comparing two entries covers everything in them.
const entrySchema = z.looseObject({ tag: z.string(), when: z.number() });
const indexSchema = z.object({ entries: z.array(entrySchema) });

/** `tag` is the migration's file name without `.sql`, and `when` is its date in milliseconds. */
export type MigrationEntry = z.infer<typeof entrySchema>;

export function parseIndex(text: string): MigrationEntry[] {
  try {
    return indexSchema.parse(JSON.parse(text)).entries;
  } catch (error) {
    throw new Error(`${INDEX_FILE} isn't a valid migration index`, { cause: error });
  }
}

export async function readIndex(folder: string): Promise<MigrationEntry[]> {
  return parseIndex(await readFile(join(folder, INDEX_FILE), 'utf8'));
}
