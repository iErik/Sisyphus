// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';
import { ONE_LINE } from './one-line.ts';

/** For how many days an invite works, and how many characters its note may have. */
export const INVITE_LIMITS = { days: { default: 7, max: 30 }, note: { max: 100 } };

/** The rules for the note. The form checks them first, and the server always checks them again. */
export const inviteNote = z.string().check(z.trim(), z.maxLength(INVITE_LIMITS.note.max), z.regex(ONE_LINE));
