import { afterEach, expect, test, vi } from 'vitest';
import { TypedDocumentString } from '../graphql/graphql.ts';
import { createApi } from './api.ts';

const Query = new TypedDocumentString<{ name: string }, { id: string }>('query Name');

afterEach(() => {
  vi.unstubAllGlobals();
});

function ask(answer: () => Promise<Response>, signal?: AbortSignal) {
  const fetchMock = vi.fn<typeof fetch>(answer);
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, result: createApi('https://example.com').query(Query, { id: '1' }, signal) };
}

test('sends the query with its variables and returns the data', async () => {
  const { fetchMock, result } = ask(() => Promise.resolve(Response.json({ data: { name: 'A' } })));
  await expect(result).resolves.toEqual({ name: 'A' });
  expect(fetchMock.mock.calls[0]?.[1]?.body).toBe('{"query":"query Name","variables":{"id":"1"}}');
});

test('keeps the code of a GraphQL error, whatever the HTTP status', async () => {
  const errors = [{ message: 'Too large', extensions: { code: 'QUERY_TOO_LARGE' } }];
  const { result } = ask(() => Promise.resolve(Response.json({ errors }, { status: 400 })));
  await expect(result).rejects.toMatchObject({
    failure: 'refused',
    message: 'Too large',
    code: 'QUERY_TOO_LARGE',
  });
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
  await expect(result).rejects.toMatchObject({ failure: 'not-graphql' });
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
