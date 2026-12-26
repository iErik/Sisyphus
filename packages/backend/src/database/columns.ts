import { timestamp } from 'drizzle-orm/pg-core';

/** A column for a moment, which stays the same whatever time zone the server is in. */
export const time = (name: string) => timestamp(name, { withTimezone: true });
