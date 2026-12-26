import type { Context } from 'hono';
import { describeError } from './database/describe-error.ts';
import { ExpectedError } from './errors.ts';

/** Answers a plain HTTP request that failed. GraphQL has its own way to do this. */
export function answerError(error: Error, context: Context): Response {
  if (error instanceof ExpectedError) {
    const { code, message } = error;
    return context.json({ error: { code, message } }, 400);
  }
  console.error('Unexpected error in a request:', describeError(error));
  const message = 'Something went wrong on the server';
  return context.json({ error: { code: 'INTERNAL_SERVER_ERROR', message } }, 500);
}
