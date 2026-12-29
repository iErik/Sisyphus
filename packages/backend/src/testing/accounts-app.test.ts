import { expect, test } from 'vitest';
import { invites } from '../invites/invites-tables.ts';
import { useAccountsApp } from './accounts-app.ts';

const { database, changeWhileWaiting } = useAccountsApp();
const LOCK = 'lock table invite in access exclusive mode';
const readInvites = () => database.select().from(invites);

test('gives the answer of a request that waited for the changes', async () => {
  expect(await changeWhileWaiting(LOCK, readInvites)).toEqual([]);
});

test('works when the request waits with two queries', async () => {
  const work = () => Promise.all([readInvites(), readInvites()]);
  expect(await changeWhileWaiting(LOCK, work)).toEqual([[], []]);
});

test('fails at once when the request never waits for a lock', async () => {
  const start = performance.now();
  const work = () => Promise.resolve('an answer');
  await expect(changeWhileWaiting(LOCK, work)).rejects.toThrow('finished without waiting for a lock');
  expect(performance.now() - start).toBeLessThan(1000);
});

test('gives the error of a request that fails before it waits', async () => {
  const work = () => Promise.reject(new Error('Its own error'));
  await expect(changeWhileWaiting(LOCK, work)).rejects.toThrow('Its own error');
});

test('says when the request is too slow, and lets it finish first', async () => {
  let isFinished = false;
  const work = async () => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    // Would wait forever if the other changes weren't undone.
    await readInvites();
    isFinished = true;
  };
  await expect(changeWhileWaiting(LOCK, work, '', 200)).rejects.toThrow("didn't wait for a lock within 200 ms");
  expect(isFinished).toBe(true);
});
