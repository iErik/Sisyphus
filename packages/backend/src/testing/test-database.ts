import { afterAll, beforeAll } from 'vitest';
import { newTestDatabase } from './new-test-database.ts';

/** Gives a test file an empty database of its own, and deletes it when the file's tests are over. */
export function useTestDatabase(): { url: string } {
  const { url, create, drop } = newTestDatabase();
  beforeAll(create);
  // PostgreSQL first writes everything to disk, which takes long while other tests run too.
  afterAll(drop, 60_000);
  return { url };
}
