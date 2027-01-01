import { STATUS_CODES } from 'node:http';
import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { describeError } from './database/describe-error.ts';
import { ExpectedError } from './errors.ts';

/** The HTTP status for each code of an `ExpectedError`. Any other code gets a 400. */
const STATUSES: Partial<Record<string, ContentfulStatusCode>> = {
  WRONG_CREDENTIALS: 401,
  NOT_SIGNED_IN: 401,
  NOT_ALLOWED: 403,
  NOT_FOUND: 404,
  INVITE_UNKNOWN: 404,
  RESET_LINK_UNKNOWN: 404,
  SETUP_ALREADY_DONE: 409,
  EMAIL_IN_USE: 409,
  PREFIX_IN_USE: 409,
  PREFIX_LOCKED: 409,
  PROJECT_ARCHIVED: 409,
  STATUS_NAME_IN_USE: 409,
  TOO_MANY_STATUSES: 409,
  BACKLOG_UNDELETABLE: 409,
  BACKLOG_IMMOVABLE: 409,
  STATUS_ISSUES_CHANGED: 409,
  DESCRIPTION_CHANGED: 409,
  ISSUE_NOT_CANCELED: 409,
  ORDER_CHANGED: 409,
  PLACE_GONE: 409,
  INVITE_USED: 410,
  INVITE_REVOKED: 410,
  INVITE_EXPIRED: 410,
  RESET_LINK_USED: 410,
  RESET_LINK_REVOKED: 410,
  RESET_LINK_EXPIRED: 410,
  TOO_MANY_ATTEMPTS: 429,
};

/** Answers a plain HTTP request that failed. GraphQL has its own way to do this. */
export function answerError(error: Error, context: Context): Response {
  if (error instanceof ExpectedError) {
    return answer(context, STATUSES[error.code] ?? 400, error.code, error.message);
  }
  // Hono's own refusals, such as of a body that is too large. They often have no message.
  if (error instanceof HTTPException && error.status < 500) {
    const name = STATUS_CODES[error.status] ?? 'Bad Request';
    const code = name.toUpperCase().replace(/\W+/g, '_');
    return answer(context, error.status, code, error.message || name);
  }
  if (!isCancellation(error, context.req.raw.signal)) {
    console.error('Unexpected error in a request:', describeError(error));
  }
  return answer(context, 500, 'INTERNAL_SERVER_ERROR', 'Something went wrong on the server');
}

export function answerNotFound(context: Context): Response {
  return answer(context, 404, 'NOT_FOUND', 'There is nothing at this address');
}

function answer(context: Context, status: ContentfulStatusCode, code: string, message: string) {
  return context.json({ error: { code, message } }, status);
}

/**
 * Whether this error only says that the client canceled its request, for example by leaving the page.
 * Anything else that goes wrong in a canceled request is still a real error. The reason is a text that
 * the server library chose, sometimes with the name of the error in front.
 */
function isCancellation(error: Error, { aborted, reason }: AbortSignal): boolean {
  return aborted && [error.message, String(error)].includes(String(reason));
}
