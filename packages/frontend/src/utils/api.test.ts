import { afterEach, expect, test, vi } from 'vitest';
import { TypedDocumentString } from '../graphql/graphql.ts';
import { createApi, type Api } from './api.ts';

const Query = new TypedDocumentString<{ name: string }, { id: string }>('query Name');

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Makes a request with an API whose server gives this answer. */
function run<Result>(answer: () => Promise<Response>, request: (api: Api) => Result) {
  const fetchMock = vi.fn<typeof fetch>(answer);
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, result: request(createApi('https://example.com')) };
}

function ask(answer: () => Promise<Response>, signal?: AbortSignal) {
  return run(answer, (api) => api.query(Query, { id: '1' }, signal));
}

test('sends the query with its variables and returns the data', async () => {
  const { fetchMock, result } = ask(() => Promise.resolve(Response.json({ data: { name: 'A' } })));
  await expect(result).resolves.toEqual({ name: 'A' });
  expect(fetchMock.mock.calls[0]?.[1]?.body).toBe('{"query":"query Name","variables":{"id":"1"}}');
});

test.each([200, 400, 401, 403, 500])('keeps the code of a GraphQL error with HTTP %i', async (status) => {
  const errors = [{ message: 'Too large', extensions: { code: 'QUERY_TOO_LARGE' } }];
  const { result } = ask(() => Promise.resolve(Response.json({ errors }, { status })));
  await expect(result).rejects.toMatchObject({
    failure: 'refused',
    message: 'Too large',
    code: 'QUERY_TOO_LARGE',
    status,
  });
});

test('keeps the code of a query that was refused before it reached GraphQL', async () => {
  const error = { code: 'UNKNOWN_ORIGIN', message: 'Check PUBLIC_URL' };
  const { result } = ask(() => Promise.resolve(Response.json({ error }, { status: 403 })));
  await expect(result).rejects.toMatchObject({ failure: 'refused', ...error, status: 403 });
});

test('fails when an answer has both data and an error', async () => {
  const errors = [{ message: 'No', extensions: { code: 'NOT_ALLOWED' } }];
  const { result } = ask(() => Promise.resolve(Response.json({ data: { name: 'A' }, errors })));
  await expect(result).rejects.toMatchObject({ failure: 'refused', code: 'NOT_ALLOWED' });
});

test.each([
  ['a web page', () => new Response('<h1>Welcome</h1>')],
  ['other JSON', () => Response.json({ status: 'ok' })],
  ['data that is text', () => Response.json({ data: 'ok' })],
  ['data that is a list', () => Response.json({ data: [] })],
  ['errors without a message', () => Response.json({ data: {}, errors: ['oops'] })],
  ['errors that are not a list', () => Response.json({ data: {}, errors: false })],
  ['nothing', () => new Response(null, { status: 500 })],
])('recognizes an answer that is not GraphQL: %s', async (_, response) => {
  const { result } = ask(() => Promise.resolve(response()));
  await expect(result).rejects.toMatchObject({ failure: 'unexpected' });
});

test.each([502, 503, 504])('takes HTTP %i from a proxy as an unreachable server', async (status) => {
  const { result } = ask(() => Promise.resolve(new Response('Bad gateway', { status })));
  await expect(result).rejects.toMatchObject({ failure: 'unreachable' });
});

test('recognizes an unreachable server', async () => {
  const { result } = ask(() => Promise.reject(new TypeError('Failed to fetch')));
  await expect(result).rejects.toMatchObject({ failure: 'unreachable' });
});

test('passes on that a request was canceled', async () => {
  const signal = AbortSignal.abort();
  const { fetchMock, result } = ask(() => Promise.reject(signal.reason as Error), signal);
  await expect(result).rejects.toBe(signal.reason);
  expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(signal);
});

/** Calls a plain address, and gives the request that `fetch` got. */
function call(answer: Response | Error, request: (api: Api) => Promise<unknown>) {
  const { fetchMock, result } = run(
    () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)),
    request,
  );
  const [url, init] = fetchMock.mock.calls[0] ?? [];
  return { result, request: new Request(url ?? '', init) };
}
const signIn = (api: Api) => api.post('/auth/sign-in', { email: 'ada@example.com' });

test('gets the answer of a plain address', async () => {
  const { result, request } = call(Response.json({ account: null }), (api) => api.get('/auth/session'));
  await expect(result).resolves.toEqual({ account: null });
  expect(request).toMatchObject({ method: 'GET', url: 'https://example.com/auth/session' });
});

test('sends JSON to a plain address', async () => {
  const { result, request } = call(Response.json({ account: null }), signIn);
  await expect(result).resolves.toEqual({ account: null });
  expect(request).toMatchObject({ method: 'POST', url: 'https://example.com/auth/sign-in' });
  expect(request.headers.get('content-type')).toBe('application/json');
  expect(await request.json()).toEqual({ email: 'ada@example.com' });
});

test.each([
  [401, 'WRONG_CREDENTIALS'],
  [429, 'TOO_MANY_ATTEMPTS'],
  [500, 'INTERNAL_SERVER_ERROR'],
])('keeps the HTTP status %i and the code of a plain error', async (status, code) => {
  const { result } = call(Response.json({ error: { code, message: 'No' } }, { status }), signIn);
  await expect(result).rejects.toMatchObject({ failure: 'refused', message: 'No', code, status });
});

test.each([
  ['a web page', new Response('<h1>Welcome</h1>'), 'unexpected'],
  ['a list', Response.json([]), 'unexpected'],
  ['an error without a message', Response.json({ error: {} }, { status: 400 }), 'unexpected'],
  ['an error page', Response.json({ status: 'no' }, { status: 404 }), 'unexpected'],
  ['a proxy without a server', new Response('Bad gateway', { status: 502 }), 'unreachable'],
  ['no connection', new TypeError('Failed to fetch'), 'unreachable'],
])('tells apart failures of a plain address: %s', async (_, answer, failure) => {
  await expect(call(answer, signIn).result).rejects.toMatchObject({ failure });
});

test('passes on that a request to a plain address was canceled', async () => {
  const signal = AbortSignal.abort();
  const { result } = call(signal.reason as Error, (api) => api.get('/auth/session', signal));
  await expect(result).rejects.toBe(signal.reason);
});
