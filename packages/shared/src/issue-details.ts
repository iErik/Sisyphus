// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';
import { ONE_LINE, SEVERAL_LINES } from './one-line.ts';

/** How many characters each field may have, counted as `countCharacters` does. */
export const ISSUE_LIMITS = {
  title: { max: 200 },
  description: { max: 100_000 },
  cancellationReason: { max: 500 },
};
const { title, description, cancellationReason: reason } = ISSUE_LIMITS;

/** Plain text, up to 500 characters, with line breaks. Empty removes the reason. */
export const cancellationReason = z
  .string()
  .check(z.trim(), z.maxLength(reason.max), z.regex(SEVERAL_LINES));

/** The rules for an issue's texts. Forms check them first, and the server always checks them again. */
export const issueDetails = z.object({
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(title.max), z.regex(ONE_LINE)),
  /** Never trimmed, because spaces at the start can mean something in Markdown. */
  description: z.string().check(z.maxLength(description.max), z.regex(SEVERAL_LINES)),
});
export type IssueDetails = z.infer<typeof issueDetails>;

/** The same rules, for a client that changes only some of the texts. */
export const issueChanges = z.partial(
  z.object({
    ...issueDetails.shape,
    cancellationReason: z.nullish(cancellationReason),
  }),
);
