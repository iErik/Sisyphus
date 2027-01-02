import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { expect, test } from 'vitest';
import { issues, partOf, status, type FakeStatus } from '../testing/issues.ts';
import { mockFetch, readQuery } from '../testing/open-app.tsx';
import { ApiContext, createApi } from './api.ts';
import { useLoadMoreController } from './issues.ts';
import { PROJECTS_KEY } from './projects.ts';

const fetchMock = mockFetch();
const api = createApi('https://sisyphus.example.com');

function setup(todo: FakeStatus) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData([...PROJECTS_KEY, 'BLDR', 'issues'], { id: 'BLDR', statuses: [partOf(todo)] });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiContext>
  );
  return renderHook(() => useLoadMoreController('BLDR'), { wrapper });
}

test('pausing blocks new loads until it resumes, and reports the first new issue', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6));
  let calls = 0;
  fetchMock.mockImplementation((_, init) => {
    if (readQuery(init).name !== 'MoreIssues') return Promise.resolve(Response.error());
    calls += 1;
    return Promise.resolve(Response.json({ data: { status: partOf(todo, '3') } }));
  });
  const { result } = setup(todo);
  act(() => { result.current.setPaused(true); });
  expect(result.current.isPaused).toBe(true);
  let whilePaused;
  await act(async () => { whilePaused = await result.current.load('To do'); });
  expect(whilePaused).toBeUndefined();
  expect(calls).toBe(0);
  act(() => { result.current.setPaused(false); });
  let outcome;
  await act(async () => { outcome = await result.current.load('To do'); });
  expect(calls).toBe(1);
  expect(outcome).toMatchObject({ before: 3, after: 6, firstNewId: 'BLDR-4' });
});

test('pausing lets a load already on its way finish, but blocks the next one', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6, 7));
  const first = Promise.withResolvers<Response>();
  const second = Promise.withResolvers<Response>();
  let calls = 0;
  fetchMock.mockImplementation((_, init) => {
    if (readQuery(init).name !== 'MoreIssues') return Promise.resolve(Response.error());
    calls += 1;
    return (calls === 1 ? first : second).promise;
  });
  const { result } = setup(todo);
  let inFlight: Promise<unknown>;
  act(() => { inFlight = result.current.load('To do'); });
  expect(calls).toBe(1);
  act(() => { result.current.setPaused(true); });
  first.resolve(Response.json({ data: { status: partOf(todo, '3') } }));
  let outcome;
  await act(async () => { outcome = await inFlight; });
  expect(outcome).toMatchObject({ before: 3, after: 6, firstNewId: 'BLDR-4' });
  let whilePaused;
  await act(async () => { whilePaused = await result.current.load('To do'); });
  expect(whilePaused).toBeUndefined();
  expect(calls).toBe(1);
  act(() => { result.current.setPaused(false); });
  let next: Promise<unknown>;
  act(() => { next = result.current.load('To do'); });
  expect(calls).toBe(2);
  second.resolve(Response.json({ data: { status: partOf(todo, '6') } }));
  let nextOutcome;
  await act(async () => { nextOutcome = await next; });
  expect(nextOutcome).toMatchObject({ before: 6, after: 7, firstNewId: 'BLDR-7' });
});
