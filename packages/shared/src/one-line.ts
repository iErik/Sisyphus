/**
 * A text on one line. PostgreSQL can't store some control characters, and the others don't belong in a
 * name or a note.
 */
export const ONE_LINE = /^\P{Cc}*$/u;
