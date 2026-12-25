import { pingDatabase, type Database } from '../database/database.ts';

/** Whether the server can do its work, which takes a database that answers. */
export async function isHealthy(database: Database): Promise<boolean> {
  try {
    await pingDatabase(database);
    return true;
  } catch (error) {
    console.error('The database did not answer the health check:', error);
    return false;
  }
}
