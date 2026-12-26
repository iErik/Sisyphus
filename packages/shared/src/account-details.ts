// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';

/** How many characters each field may have. The library that keeps the passwords uses these too. */
export const ACCOUNT_LIMITS = {
  name: { max: 100 },
  email: { max: 254 },
  password: { min: 12, max: 128 },
};
const { name, email, password } = ACCOUNT_LIMITS;

/** The rules for a new account. Forms check them first, and the server always checks them again. */
export const accountDetails = z.object({
  // PostgreSQL can't store some control characters, and the others don't belong in a name.
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(name.max), z.regex(/^\P{Cc}*$/u)),
  email: z.email().check(z.maxLength(email.max), z.toLowerCase()),
  password: z.string().check(z.minLength(password.min), z.maxLength(password.max)),
});
export type AccountDetails = z.infer<typeof accountDetails>;

/** Counts the way these rules do: an emoji such as 🪨 is one character, although its `length` is 2. */
export function countCharacters(text: string): number {
  return Array.from(text).length;
}
