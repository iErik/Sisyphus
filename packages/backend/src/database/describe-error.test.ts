import { DrizzleQueryError } from 'drizzle-orm/errors';
import { expect, test } from 'vitest';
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
