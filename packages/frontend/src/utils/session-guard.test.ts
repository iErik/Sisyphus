import { expect, test, vi } from 'vitest';
import { TypedDocumentString } from '../graphql/graphql.ts';
import { ADA } from '../testing/open-app.tsx';
import { RequestError } from './api.ts';
import { createQueryClient } from './query-client.ts';
import { guardSession } from './session-guard.ts';
import { sessionQuery, SIGN_OUT_KEY, type Session } from './session.ts';

const NOBODY: Session = { account: null };
const GRACE: Session = { account: { ...ADA, id: '2' } };
const REFUSAL = new RequestError('refused', 'No', { code: 'NOT_SIGNED_IN' });

/** Ada's session. `get` answers who is signed in now. */
function startSession() {
  const get = vi.fn<() => Promise<Session>>();
  const query = vi.fn<() => Promise<unknown>>().mockRejectedValue(REFUSAL);
  const onSessionEnd = vi.fn();
  const client = createQueryClient();
  const api = guardSession({ get, query, post: vi.fn() } as never, client, onSessionEnd);
  client.setQueryData(sessionQuery(api).queryKey, { account: ADA });
  /** Sends a request, and notes what comes back. */
  const send = () => {
    const onAnswer = vi.fn();
    api.query(new TypedDocumentString('{ any }'), {}).then(onAnswer, onAnswer);
    return onAnswer;
  };
  /** Starts signing out, and gives a way to finish it. */
  const signOut = () => {
    const { promise, resolve, reject } = Promise.withResolvers<undefined>();
    const mutation = { mutationKey: SIGN_OUT_KEY, mutationFn: () => promise };
    client.getMutationCache().build(client, mutation).execute(undefined).catch(() => undefined);
    return { finish: () => { resolve(undefined); }, fail: () => { reject(new Error('No answer')); } };
  };
  return { get, query, onSessionEnd, send, signOut };
}

/** Lets everything finish that isn't waiting for the test. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test.each([
  ['nobody is', NOBODY],
  ['someone else is', GRACE],
])('reports that the session ended when %s signed in now, and never shows the error', async (_, now) => {
  const { get, onSessionEnd, send } = startSession();
  const check = Promise.withResolvers<Session>();
  get.mockReturnValue(check.promise);
  const onAnswer = send();
  await settle();
  expect(onSessionEnd).not.toHaveBeenCalled();
  check.resolve(now);
  await settle();
  expect(onSessionEnd).toHaveBeenCalledOnce();
  expect(onAnswer).not.toHaveBeenCalled();
});

test('gives the error once it knows that the same person is still signed in, or nobody can tell', async () => {
  const { get, onSessionEnd, send } = startSession();
  for (const answer of ['the same', 'none']) {
    const check = Promise.withResolvers<Session>();
    get.mockReturnValueOnce(check.promise);
    const onAnswer = send();
    await settle();
    expect(onAnswer).not.toHaveBeenCalled();
    if (answer === 'none') check.reject(new RequestError('unreachable', 'No answer'));
    else check.resolve({ account: ADA });
    await settle();
    expect(onAnswer).toHaveBeenCalledExactlyOnceWith(REFUSAL);
  }
  expect(get).toHaveBeenCalledTimes(2);
  expect(onSessionEnd).not.toHaveBeenCalled();
});

test('asks once for several requests that are refused together', async () => {
  const { get, send } = startSession();
  get.mockResolvedValue({ account: ADA });
  const answers = [send(), send()];
  await settle();
  for (const onAnswer of answers) expect(onAnswer).toHaveBeenCalledWith(REFUSAL);
  expect(get).toHaveBeenCalledOnce();
});

test('shows nothing when a request is refused while someone signs out', async () => {
  const { get, onSessionEnd, send, signOut } = startSession();
  get.mockResolvedValue(NOBODY);
  const { finish } = signOut();
  const onAnswer = send();
  await settle();
  finish();
  await settle();
  expect(onAnswer).not.toHaveBeenCalled();
  expect(onSessionEnd).not.toHaveBeenCalled();
});

test('gives the error when signing out fails, and notices the end of the session after that', async () => {
  const { get, onSessionEnd, send, signOut } = startSession();
  get.mockResolvedValue(NOBODY);
  const { fail } = signOut();
  const onAnswer = send();
  await settle();
  expect(onAnswer).not.toHaveBeenCalled();
  fail();
  await settle();
  expect(onAnswer).toHaveBeenCalledExactlyOnceWith(REFUSAL);
  expect(onSessionEnd).not.toHaveBeenCalled();

  send();
  await settle();
  expect(onSessionEnd).toHaveBeenCalledOnce();
});

test.each(['before', 'during'])('knows how signing out ended when it started %s the check', async (start) => {
  for (const end of ['finish', 'fail'] as const) {
    const { get, onSessionEnd, send, signOut } = startSession();
    const check = Promise.withResolvers<Session>();
    get.mockReturnValue(check.promise);
    const early = start === 'before' ? signOut() : undefined;
    const onAnswer = send();
    await settle();
    const signingOut = early ?? signOut();
    // When it started before the check, it also ends before the check does.
    if (early) signingOut[end]();
    await settle();
    check.resolve(NOBODY);
    await settle();
    if (!early) signingOut[end]();
    await settle();
    expect(onAnswer).toHaveBeenCalledTimes(end === 'fail' ? 1 : 0);
    expect(onSessionEnd).not.toHaveBeenCalled();
  }
});

test('gives answers and other errors at once, without asking', async () => {
  const { get, query, send } = startSession();
  const other = new RequestError('refused', 'No', { code: 'NOT_ALLOWED' });
  query.mockResolvedValueOnce('data').mockRejectedValueOnce(other);
  const answers = [send(), send()];
  await settle();
  expect(answers.map(({ mock }) => mock.calls)).toEqual([[['data']], [[other]]]);
  expect(get).not.toHaveBeenCalled();
});
