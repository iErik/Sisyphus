import { GraphQLError, Kind, type GraphQLSchema } from 'graphql';
import { createYoga, type Plugin } from 'graphql-yoga';
import { Hono } from 'hono';
import type { Database } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';
import { ExpectedError } from '../errors.ts';
import { fieldLimitRule } from './field-limit.ts';

export interface GraphqlOptions {
  database: Database;
  schema: GraphQLSchema;
  /** Whether browsers get an editor for trying out queries. */
  queryEditor: boolean;
  /** Ends live updates when it aborts. They would otherwise stay open and hold up a shutdown. */
  stopping: AbortSignal;
}

// Reading and parsing a query keeps the server from answering anyone else. 1 MB leaves plenty of room
// for long descriptions and comments.
const MAX_REQUEST_BYTES = 1_000_000;

const limitFields: Plugin = {
  onValidate: ({ addValidationRule }) => {
    addValidationRule(fieldLimitRule);
  },
};

export function graphqlRoutes({ database, schema, queryEditor, stopping }: GraphqlOptions): Hono {
  const yoga = createYoga({
    schema,
    context: () => ({ database }),
    // By default, Yoga lets every website read the answers.
    cors: false,
    graphiql: queryEditor,
    landingPage: false,
    maskedErrors: { maskError: toClientError },
    // It would log every expected error too. `toClientError` logs the ones that matter.
    logging: false,
    maxRequestBodySize: MAX_REQUEST_BYTES,
    plugins: [limitFields],
  });

  const routes = new Hono();
  routes.on(['GET', 'POST'], '/graphql', async (context) => {
    const response = await yoga.fetch(context.req.raw);
    const isLive = response.headers.get('content-type')?.startsWith('text/event-stream');
    if (!isLive || !response.body) return response;
    return new Response(response.body.pipeThrough(endWhen(stopping)), response);
  });
  return routes;
}

/** Passes a stream on unchanged, and ends it normally when the signal aborts. */
function endWhen(signal: AbortSignal): TransformStream {
  const finished = new AbortController();
  const finish = () => {
    finished.abort();
  };
  // Kept in a variable because the types don't know `cancel` yet, which Node calls.
  const transformer = {
    start: (controller: TransformStreamDefaultController) => {
      const end = () => {
        controller.terminate();
      };
      // The shutdown may have started while the subscription was being set up.
      if (signal.aborted) end();
      else signal.addEventListener('abort', end, { once: true, signal: finished.signal });
    },
    // The signal lives as long as the server, so a finished stream must stop listening to it.
    flush: finish,
    cancel: finish,
  };
  return new TransformStream(transformer);
}

/** Decides what a client may know about an error. */
function toClientError(error: unknown): GraphQLError {
  const cause = error instanceof GraphQLError ? error.cause : error;
  // A mistake in the query itself, such as an unknown field. An error with a path happened while
  // running the query, and could hold anything.
  if (error instanceof GraphQLError && !cause && !error.path) return error;
  if (error instanceof GraphQLError && isAboutVariable(error)) return error;

  const location =
    error instanceof GraphQLError ? { nodes: error.nodes ?? null, path: error.path } : {};
  if (cause instanceof ExpectedError) {
    return new GraphQLError(cause.message, { ...location, extensions: { code: cause.code } });
  }
  const field = error instanceof GraphQLError && error.path?.length ? ` at ${error.path.join('.')}` : '';
  console.error(`Unexpected error in a GraphQL request${field}:`, describeError(cause ?? error));
  return new GraphQLError('Something went wrong on the server', {
    ...location,
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  });
}

/** Whether the client sent a wrong value for a variable. Errors in our own code point to a field. */
function isAboutVariable({ nodes }: GraphQLError): boolean {
  const kind = nodes?.[0]?.kind;
  return kind === Kind.VARIABLE_DEFINITION || kind === Kind.VARIABLE;
}
