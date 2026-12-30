// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';
import { ONE_LINE } from './one-line.ts';

/** How many characters a name may have, counted as `countCharacters` does, and how many statuses a project. */
export const STATUS_LIMITS = { name: { max: 40 }, perProject: 30 };

/** The rules for a status. The form checks them first, and the server always checks them again. */
export const statusDetails = z.object({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(STATUS_LIMITS.name.max), z.regex(ONE_LINE)),
});

/** The same rules, for a client that changes only some of the details. */
export const statusChanges = z.partial(statusDetails);

/** Whether two statuses of a project would have the same name. Capitals make no difference. */
export const isSameStatusName = (one: string, other: string) => toComparable(one) === toComparable(other);

// Some letters, such as "é", can be written in two ways that look the same.
const toComparable = (name: string) => name.normalize().toLowerCase();
