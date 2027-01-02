import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { expect, test } from 'vitest';
import { issues, partOf, status, type FakeStatus } from '../testing/issues.ts';
import { mockFetch, readQuery } from '../testing/open-app.tsx';
import { ApiContext, createApi } from './api.ts';
import { LoadMoreContext, useLoadMoreAtEnd, useLoadMoreController } from './issues.ts';
import { PROJECTS_KEY } from './projects.ts';
import { ROW_PROPS, useRowKeys } from './row-keys.ts';

const fetchMock = mockFetch();
const api = createApi('https://sisyphus.example.com');

function issuesClient(todo: FakeStatus) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData([...PROJECTS_KEY, 'BLDR', 'issues'], { id: 'BLDR', statuses: [partOf(todo)] });
  return queryClient;
}

function setup(todo: FakeStatus) {
  const queryClient = issuesClient(todo);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiContext>
  );
  return { ...renderHook(() => useLoadMoreController('BLDR'), { wrapper }), queryClient };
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
  let secondOutcome: unknown = 'pending';
  let secondCall: Promise<unknown> | undefined;
  act(() => {
    secondCall = result.current.load('To do');
    void secondCall.then((value) => { secondOutcome = value; });
  });
  await act(async () => { await Promise.resolve(); });
  expect(secondOutcome).toBeUndefined();
  expect(calls).toBe(1);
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

function BoundaryHarness() {
  const control = useLoadMoreController('BLDR');
  return (
    <LoadMoreContext value={control}>
      <BoundaryRows />
      <button type="button" onClick={() => { void control.load('To do'); }}>Start load</button>
      <button type="button" onClick={() => { control.setPaused(true); }}>Pause</button>
    </LoadMoreContext>
  );
}

function BoundaryRows() {
  const listRef = useRef<HTMLDivElement>(null);
  useRowKeys(listRef, useLoadMoreAtEnd());
  return (
    <div ref={listRef}>
      <button type="button" {...ROW_PROPS} id="BLDR-3" data-more-after="To do">BLDR-3</button>
      <button type="button" {...ROW_PROPS} id="BLDR-4">BLDR-4</button>
    </div>
  );
}

test('a paused keyboard boundary does not join an in-flight load or move focus', async () => {
  const todo = status('To do', 'NOT_STARTED', issues(1, 2, 3, 4, 5, 6));
  const first = Promise.withResolvers<Response>();
  let calls = 0;
  fetchMock.mockImplementation((_, init) => {
    if (readQuery(init).name !== 'MoreIssues') return Promise.resolve(Response.error());
    calls += 1;
    return first.promise;
  });
  const queryClient = issuesClient(todo);
  render(
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>
        <BoundaryHarness />
      </QueryClientProvider>
    </ApiContext>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Start load' }));
  await waitFor(() => { expect(calls).toBe(1); });
  fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
  const row = screen.getByRole('button', { name: 'BLDR-3' });
  row.focus();
  expect(fireEvent.keyDown(row, { key: 'j' })).toBe(false);
  first.resolve(Response.json({ data: { status: partOf(todo, '3') } }));
  await waitFor(() => {
    const data = queryClient.getQueryData<{ statuses: { issues: { issues: unknown[] } }[] }>([...PROJECTS_KEY, 'BLDR', 'issues']);
    expect(data?.statuses[0]?.issues.issues).toHaveLength(6);
  });
  expect(document.activeElement).toBe(row);
});
