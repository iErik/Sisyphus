// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';
import { isIssuePrefix } from './issue-prefix.ts';
import { ONE_LINE, SEVERAL_LINES } from './one-line.ts';

/** How many characters each field may have, counted as `countCharacters` does. */
export const PROJECT_LIMITS = { name: { max: 100 }, description: { max: 1000 } };
const { name, description } = PROJECT_LIMITS;

/** The rules for a new project. The form checks them first, and the server always checks them again. */
export const projectDetails = z.object({
  name: z.string().check(z.trim(), z.minLength(1), z.maxLength(name.max), z.regex(ONE_LINE)),
  description: z.nullish(
    z.string().check(z.trim(), z.maxLength(description.max), z.regex(SEVERAL_LINES)),
  ),
  // Checked before it's in capitals, because those of "ß" are "SS".
  prefix: z.string().check(z.trim(), z.refine(isIssuePrefix), z.toUpperCase()),
});
export type ProjectDetails = z.infer<typeof projectDetails>;

/** The same rules, for a client that changes only some of the details. */
export const projectChanges = z.partial(projectDetails);
