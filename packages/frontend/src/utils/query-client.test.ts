import { expect, test, vi } from 'vitest';
import { ADA } from '../testing/open-app.tsx';
import { RequestError } from './api.ts';
import { createQueryClient } from './query-client.ts';
import { sessionQuery, type Session } from './session.ts';

const NOBODY: Session = { account: null };
const GRACE: Session = { account: { ...ADA, id: '2' } };

/** A cache of Ada's session. `get` answers who is signed in now, and `refuse` fails a request. */
function startSession() {
  const get = vi.fn<() => Promise<Session>>();
  const onSessionEnd = vi.fn();
  const api = { get: get as never, query: vi.fn(), post: vi.fn() };
  const client = createQueryClient(api, onSessionEnd);
  client.setQueryData(sessionQuery(api).queryKey, { account: ADA });
  const refuse = async (key: string, code = 'NOT_SIGNED_IN') => {
    const error = new RequestError('refused', 'No', { code });
    await expect(client.query({ queryKey: [key], queryFn: () => Promise.reject(error) })).rejects.toBe(error);
    // Lets the question about the session finish.
    await new Promise((resolve) => setTimeout(resolve));
  };
  return { get, onSessionEnd, client, refuse };
}

test('reports once that the session ended, also when answers arrive late', async () => {
  const { get, onSessionEnd, refuse } = startSession();
  get.mockResolvedValueOnce(NOBODY);
  await Promise.all([refuse('a'), refuse('b'), refuse('c')]);
  expect(onSessionEnd).toHaveBeenCalledOnce();

  // Someone has signed in since.
  get.mockResolvedValue(GRACE);
  await refuse('late');
  expect(onSessionEnd).toHaveBeenCalledOnce();
});

test('reports it when someone else is signed in now', async () => {
  const { get, onSessionEnd, refuse } = startSession();
  get.mockResolvedValue(GRACE);
  await refuse('a');
  expect(onSessionEnd).toHaveBeenCalledOnce();
});

test('notices it when saving something is refused', async () => {
  const { get, onSessionEnd, client } = startSession();
  get.mockResolvedValue(NOBODY);
  const error = new RequestError('refused', 'No', { code: 'NOT_SIGNED_IN' });
  const save = client.getMutationCache().build(client, { mutationFn: () => Promise.reject(error) });
  await expect(save.execute(undefined)).rejects.toBe(error);
  await vi.waitFor(() => {
    expect(onSessionEnd).toHaveBeenCalledOnce();
  });
});

test('goes on when the same person is still signed in, or nobody can tell', async () => {
  const { get, onSessionEnd, refuse } = startSession();
  get.mockResolvedValueOnce({ account: ADA });
  await refuse('a');
  get.mockRejectedValueOnce(new RequestError('unreachable', 'No answer'));
  await refuse('b');
  expect(get).toHaveBeenCalledTimes(2);
  expect(onSessionEnd).not.toHaveBeenCalled();
});

test("doesn't ask after other errors", async () => {
  const { get, refuse } = startSession();
  await refuse('a', 'NOT_ALLOWED');
  expect(get).not.toHaveBeenCalled();
});
