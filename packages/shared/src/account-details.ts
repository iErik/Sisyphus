// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';

/** The rules for a new account. Forms check them first, and the server always checks them again. */
export const accountDetails = z.object({
  // PostgreSQL can't store some control characters, and the others don't belong in a name.
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(100), z.regex(/^\P{Cc}*$/u)),
  email: z.email().check(z.maxLength(254), z.toLowerCase()),
  password: z.string().check(z.minLength(12), z.maxLength(128)),
});
export type AccountDetails = z.infer<typeof accountDetails>;
