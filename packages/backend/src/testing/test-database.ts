import { afterAll, beforeAll } from 'vitest';
import { newTestDatabase } from './new-test-database.ts';

/** Gives a test file an empty database of its own, and deletes it when the file's tests are over. */
export function useTestDatabase(): { url: string } {
  const { url, create, drop } = newTestDatabase();
  beforeAll(create);
  afterAll(drop);
  return { url };
}
