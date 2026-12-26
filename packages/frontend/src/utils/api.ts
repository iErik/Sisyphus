import { createContext, use } from 'react';
import type { TypedDocumentString } from '../graphql/graphql.ts';

export type RequestFailure =
  /** Nothing answered, or the connection broke. */
  | 'unreachable'
  /** Something answered, but not with GraphQL. The address may belong to another website. */
  | 'not-graphql'
  /** The server answered with an error. */
  | 'refused';

export class RequestError extends Error {
  readonly failure: RequestFailure;
  /** The server's name for the error, such as QUERY_TOO_LARGE. */
  readonly code: string | undefined;

  constructor(
    failure: RequestFailure,
    message: string,
    { code, cause }: { code?: string | undefined; cause?: unknown } = {},
  ) {
    super(message, { cause });
    this.failure = failure;
    this.code = code;
  }
}

export interface Api {
  /** Runs a query and returns its data. Fails with a `RequestError`, unless it was canceled. */
  query: <Data, Variables>(
    document: TypedDocumentString<Data, Variables>,
    variables: Variables,
    signal?: AbortSignal,
  ) => Promise<Data>;
}

// What a proxy, such as Vite's, answers when the server behind it is down.
const GATEWAY_ERRORS = [502, 503, 504];

export function createApi(address: string): Api {
  const endpoint = new URL('/graphql', address);
  return {
    query: async <Data, Variables>(
      document: TypedDocumentString<Data, Variables>,
      variables: Variables,
      signal?: AbortSignal,
    ) => {
      const { status, body } = await post(
        endpoint,
        JSON.stringify({ query: document.toString(), variables }),
        signal,
      );
      // GraphQL errors can come with any HTTP status, so look at the body first.
      const result = parseResult(body);
      if (!result) {
        if (GATEWAY_ERRORS.includes(status)) throw unreachable();
        throw new RequestError(
          'not-graphql',
          `The server gave an unexpected answer (HTTP ${status.toString()}).`,
        );
      }
      const error = result.errors?.[0];
      if (error) {
        const code = error.extensions?.code;
        throw new RequestError('refused', error.message, {
          code: typeof code === 'string' ? code : undefined,
        });
      }
      return result.data as Data;
    },
  };
}

async function post(endpoint: URL, body: string, signal: AbortSignal | undefined) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        accept: 'application/graphql-response+json, application/json',
        'content-type': 'application/json',
      },
      body,
      signal: signal ?? null,
    });
    return { status: response.status, body: await response.text() };
  } catch (error) {
    if (signal?.aborted) throw error;
    throw unreachable(error);
  }
}

function unreachable(cause?: unknown): RequestError {
  return new RequestError(
    'unreachable',
    'Can’t reach the server. Check that it’s running, then try again.',
    { cause },
  );
}

interface GraphqlResult {
  data?: unknown;
  errors?: { message: string; extensions?: { code?: unknown } }[];
}

/** Reads an answer, or returns nothing when it isn't a GraphQL one. */
function parseResult(body: string): GraphqlResult | undefined {
  try {
    const value = JSON.parse(body) as GraphqlResult | null;
    const data = value?.data ?? undefined;
    const hasData = typeof data === 'object' && !Array.isArray(data);
    // An answer with errors must explain them, or the page would show an empty message.
    const isValid =
      value?.errors === undefined
        ? hasData
        : Array.isArray(value.errors) && typeof value.errors[0]?.message === 'string';
    return value && isValid ? value : undefined;
  } catch {
    return undefined;
  }
}

export const ApiContext = createContext<Api | undefined>(undefined);

/** The API of the server that the app was started with. */
export function useApi(): Api {
  const api = use(ApiContext);
  if (!api) throw new Error('useApi needs an ApiContext around it');
  return api;
}
