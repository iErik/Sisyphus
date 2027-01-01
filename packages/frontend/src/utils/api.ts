import { createContext, use } from 'react';
import type { TypedDocumentString } from '../graphql/graphql.ts';

export type RequestFailure =
  /** Nothing answered, or the connection broke. */
  | 'unreachable'
  /** Something answered, but not the way Sisyphus does. The address may be another website's. */
  | 'unexpected'
  /** The server answered with an error. */
  | 'refused';

export class RequestError extends Error {
  readonly failure: RequestFailure;
  /** The server's name for the error, such as QUERY_TOO_LARGE. */
  readonly code: string | undefined;
  /** The HTTP status of the answer, if there was one. */
  readonly status: number | undefined;

  constructor(
    failure: RequestFailure,
    message: string,
    { code, status, cause }: { code?: string | undefined; status?: number; cause?: unknown } = {},
  ) {
    super(message, { cause });
    this.failure = failure;
    this.code = code;
    this.status = status;
  }
}

export interface Api {
  /** Where the app talks to the server, such as https://sisyphus.example.com. */
  readonly address: string;
  /** Runs a query and returns its data. Fails with a `RequestError`, unless it was canceled. */
  query: <Data, Variables>(
    document: TypedDocumentString<Data, Variables>,
    variables: Variables,
    signal?: AbortSignal,
  ) => Promise<Data>;
  /** Asks one of the plain addresses, which aren't part of GraphQL. Fails the way `query` does. */
  get: <Data>(path: AuthPath, signal?: AbortSignal) => Promise<Data>;
  /** Sends JSON to one of the plain addresses. Fails the way `query` does. */
  post: <Data>(path: AuthPath, body?: object) => Promise<Data>;
}

type AuthPath = `/auth/${string}`;

// What a proxy, such as Vite's, answers when the server behind it is down.
const GATEWAY_ERRORS = [502, 503, 504];

export function createApi(address: string): Api {
  /** Every request goes through here. Returns the JSON object of an answer that isn't an error. */
  const send = async (path: string, init: RequestInit): Promise<Answer> => {
    const { status, text } = await load(new URL(path, address), init);
    const body = parseObject(text);
    // GraphQL errors can come with any HTTP status, so look at the body first.
    const error = body && findError(body);
    if (error) {
      const code = typeof error.code === 'string' ? error.code : undefined;
      throw new RequestError('refused', error.message, { code, status });
    }
    if (GATEWAY_ERRORS.includes(status)) throw unreachable({ status });
    if (!body || status >= 400) throw unexpected(status);
    return { status, body };
  };

  return {
    address,
    query: async <Data, Variables>(
      document: TypedDocumentString<Data, Variables>,
      variables: Variables,
      signal?: AbortSignal,
    ) => {
      const request = jsonPost({ query: document.toString(), variables });
      const { status, body } = await send('/graphql', { ...request, signal: signal ?? null });
      // Errors that `findError` can't read would otherwise go unnoticed.
      if (!isObject(body.data) || body.errors !== undefined) throw unexpected(status);
      return body.data as Data;
    },
    get: async <Data>(path: AuthPath, signal?: AbortSignal) =>
      (await send(path, { signal: signal ?? null })).body as Data,
    post: async <Data>(path: AuthPath, body: object = {}) =>
      (await send(path, jsonPost(body))).body as Data,
  };
}

type JsonObject = Partial<Record<string, unknown>>;

interface Answer {
  status: number;
  body: JsonObject;
}

function jsonPost(body: object): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

async function load(url: URL, init: RequestInit): Promise<{ status: number; text: string }> {
  const headers = new Headers(init.headers);
  headers.set('accept', 'application/graphql-response+json, application/json');
  try {
    const response = await fetch(url, { ...init, headers });
    return { status: response.status, text: await response.text() };
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw unreachable({ cause: error });
  }
}

function unreachable(details: { status?: number; cause?: unknown }): RequestError {
  const message = 'Can’t reach the server. Check that it’s running, then try again.';
  return new RequestError('unreachable', message, details);
}

function unexpected(status: number): RequestError {
  const message = `The server gave an unexpected answer (HTTP ${status.toString()}).`;
  return new RequestError('unexpected', message, { status });
}

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseObject(text: string): JsonObject | undefined {
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Finds the error in an answer: the first of GraphQL's `errors`, or the `error` that every other
 * address sends. One without a message doesn't count, or the page would show an empty message.
 */
function findError({ errors, error }: JsonObject): { message: string; code: unknown } | undefined {
  const found: unknown = Array.isArray(errors) ? errors[0] : error;
  if (!isObject(found) || typeof found.message !== 'string') return undefined;
  const { message, code, extensions } = found;
  return { message, code: isObject(extensions) ? extensions.code : code };
}

export const ApiContext = createContext<Api | undefined>(undefined);

/** The API of the server that the app was started with. */
export function useApi(): Api {
  const api = use(ApiContext);
  if (!api) throw new Error('useApi needs an ApiContext around it');
  return api;
}
