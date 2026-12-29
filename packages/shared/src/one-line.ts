/**
 * A text on one line. PostgreSQL can't store some control characters, and the others don't belong in a
 * name or a note.
 */
export const ONE_LINE = /^\P{Cc}*$/u;

/** Like `ONE_LINE`, but with line breaks and tabs. */
export const SEVERAL_LINES = /^[\P{Cc}\n\r\t]*$/u;
