import { GraphQLError, Kind, type ExecutionArgs, type GraphQLSchema } from 'graphql';
import { createYoga, isAsyncIterable, type Plugin, type YogaInitialContext } from 'graphql-yoga';
import { Hono } from 'hono';
import { updateCookies } from '../accounts/auth-http.ts';
import { createAuth, type Auth, type AuthSettings } from '../accounts/auth.ts';
import { requireAccount } from '../accounts/permissions.ts';
import { findSession } from '../accounts/sessions.ts';
import type { Database } from '../database/database.ts';
import { describeError } from '../database/describe-error.ts';
import type { Mailer } from '../email/mailer.ts';
import { ExpectedError } from '../errors.ts';
import { needsAccount } from './access.ts';
import type { Context } from './builder.ts';
import { fieldLimitRule } from './field-limit.ts';
import { introspectionLimitsRule } from './introspection-limits.ts';
import { refuseInvalidJson } from './invalid-json.ts';
import { createSessionGuard } from './live-sessions.ts';
import { limitQuerySize } from './query-size.ts';

export interface GraphqlOptions {
  database: Database;
  schema: GraphQLSchema;
  auth: AuthSettings;
  /** Whether browsers get an editor for trying out queries. */
  queryEditor: boolean;
  /** Ends live updates when it aborts. They would otherwise stay open and hold up a shutdown. */
  stopping: AbortSignal;
  /** Missing when the server has no settings for email. */
  mailer?: Mailer | undefined;
  /** Where the source code of this server is. Missing when nobody changed it. */
  sourceUrl?: string | undefined;
}

// Reading and parsing a query keeps the server from answering anyone else. 1 MB leaves plenty of room
// for long descriptions and comments.
const MAX_REQUEST_BYTES = 1_000_000;

const validationLimits: Plugin = {
  onValidate: ({ addValidationRule }) => {
    addValidationRule(fieldLimitRule);
    addValidationRule(introspectionLimitsRule);
  },
};

interface RenewalListener {
  /**
   * Gets the new cookie when the request renewed its session. Yoga copies this object, so a value set
   * on it would get lost.
   */
  onRenewed: (cookie: string) => void;
}

/**
 * Finds out who is asking, and refuses the whole request when it needs an account and there is none.
 * It can't be a validation rule, because Yoga remembers whether a query is valid, whoever sends it.
 */
function checkAccess(database: Database, auth: Auth): Plugin {
  const guard = createSessionGuard(database, toClientError);
  const check = async (args: ExecutionArgs, options?: { renew: boolean }) => {
    if (!needsAccount(args.schema, args.document, args.operationName)) return undefined;
    const context = args.contextValue as YogaInitialContext & Context & RenewalListener;
    const session = await findSession(auth, context.request.headers, options);
    context.account = requireAccount(session?.account);
    context.session = session;
    if (session?.renewedCookie) context.onRenewed(session.renewedCookie);
    return session;
  };
  return {
    onExecute: async ({ args }) => {
      await check(args);
    },
    onSubscribe: async ({ args }) => {
      // Clients reconnect by themselves, so a forgotten tab would renew its session forever.
      const session = await check(args, { renew: false });
      if (!session) return undefined;
      return {
        onSubscribeResult: ({ result, setResult }) => {
          if (isAsyncIterable(result)) setResult(guard(result, session.id));
        },
      };
    },
  };
}

export function graphqlRoutes(options: GraphqlOptions): Hono {
  const { database, schema, queryEditor, stopping } = options;
  const auth = createAuth(database, options.auth);
  const yoga = createYoga<RenewalListener>({
    schema,
    context: () => ({
      database,
      publicUrl: options.auth.publicUrl,
      mailer: options.mailer,
      sourceUrl: options.sourceUrl,
      authSecret: options.auth.authSecret,
      account: undefined,
      session: undefined,
    }),
    // By default, Yoga lets every website read the answers.
    cors: false,
    graphiql: queryEditor,
    landingPage: false,
    maskedErrors: { maskError: toClientError },
    // It would log every expected error too. `toClientError` logs the ones that matter.
    logging: false,
    maxRequestBodySize: MAX_REQUEST_BYTES,
    plugins: [refuseInvalidJson, limitQuerySize, validationLimits, checkAccess(database, auth)],
  });

  const routes = new Hono();
  routes.on(['GET', 'POST'], '/graphql', async (context) => {
    let renewedCookie: string | undefined;
    const response = await yoga.fetch(context.req.raw, {
      onRenewed: (cookie) => {
        renewedCookie = cookie;
      },
    });
    const isLive = response.headers.get('content-type')?.startsWith('text/event-stream');
    context.res =
      isLive && response.body
        ? new Response(response.body.pipeThrough(endWhen(stopping)), response)
        : response;
    if (renewedCookie) updateCookies(context, [renewedCookie]);
    // Answers depend on who is asking.
    context.header('cache-control', 'no-store');
    return context.res;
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
