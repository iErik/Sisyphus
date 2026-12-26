import { sql } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { expect, test } from 'vitest';
import { findFreePort } from '../testing/find-free-port.ts';
import { openDatabase } from './database.ts';
import { describeError } from './describe-error.ts';

const failed = new DrizzleQueryError('select $1', ['hunter2'], new Error('no such table'));

test.each([
  ['a failed query', failed, 'A query failed: no such table'],
  ['an error it caused', new Error('Broken', { cause: failed }), 'A query failed: no such table'],
  ['an error with the same message', new Error(failed.message), 'A query failed'],
  ['its message', `Error: ${failed.message}`, 'Error: A query failed'],
  ['an object', { password: 'hunter2' }, '(object)'],
])('describes %s without its values', (_, error, expected) => {
  expect(describeError(error)).toContain(expected);
  expect(describeError(error)).not.toContain('hunter2');
});

test('describes an error without a stack', () => {
  const error = new TypeError('Broken');
  error.stack = '';
  expect(describeError(error)).toBe('TypeError: Broken');
});

test('says why the database is unreachable', async () => {
  const port = (await findFreePort()).toString();
  const database = openDatabase(`postgres://ada:hunter2@localhost:${port}/sisyphus`);
  const query = await database.execute(sql`select 1`).catch(describeError);
  expect(query).toMatch(/^A query failed: connect ECONNREFUSED/);
  const transaction = await database.transaction(() => Promise.resolve()).catch(describeError);
  expect(transaction).toContain('connect ECONNREFUSED');
  await database.$client.end();
});

test('gives every reason when there are several, and says so when there is none', () => {
  const reasons = new AggregateError([new Error('first'), new Error('second')], '');
  expect(describeError(new DrizzleQueryError('', [], reasons))).toBe('A query failed: first; second');
  const silent = new DrizzleQueryError('', [], new Error(''));
  expect(describeError(silent)).toBe('A query failed: no reason given');
});

test.each([
  ['another failed query', failed],
  ['an error with its message', new Error(failed.message)],
  ['several failed queries', new AggregateError([failed, failed], '')],
])('leaves out the values when a failed query was caused by %s', (_, cause) => {
  const description = describeError(new DrizzleQueryError('', [], cause));
  expect(description).toContain('A query failed: A query failed');
  expect(description).not.toContain('hunter2');
});

test('describes errors that cause each other only once', () => {
  const first = new Error('first');
  const second = new Error('second', { cause: first });
  first.cause = second;
  expect(describeError(first).match(/Error: (first|second)/g)).toEqual(['Error: first', 'Error: second']);
});

test('leaves out a cause that is null', () => {
  expect(describeError(new Error('Broken', { cause: null }))).not.toContain('Caused by');
});
