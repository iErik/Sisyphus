import { expect, test } from 'vitest';
import { readConfig } from './config.ts';

const DATABASE_URL = 'postgres://user:secret@localhost:5432/sisyphus';

test('reads the settings', () => {
  expect(readConfig({ DATABASE_URL, PORT: '8080' })).toEqual({
    databaseUrl: DATABASE_URL,
    port: 8080,
    isDevelopment: false,
  });
});

test('uses port 3000 by default', () => {
  expect(readConfig({ DATABASE_URL }).port).toBe(3000);
});

test.each([
  ['development', true],
  ['production', false],
])('knows whether %j is development', (NODE_ENV, expected) => {
  expect(readConfig({ DATABASE_URL, NODE_ENV }).isDevelopment).toBe(expected);
});

test('names every variable that is missing or invalid', () => {
  expect(() => readConfig({ PORT: 'http' })).toThrow(
    'Invalid configuration: DATABASE_URL is missing; PORT must be a port number',
  );
});

test.each(['', '0', '65536', '-1', '80.5'])('rejects %j as a port', (PORT) => {
  expect(() => readConfig({ DATABASE_URL, PORT })).toThrow('PORT must be');
});

test.each(['mysql://user:secret@localhost/db', 'user:secret@localhost', ''])(
  'rejects %j as a database without showing it',
  (invalid) => {
    const read = () => readConfig({ DATABASE_URL: invalid });
    expect(read).toThrow('DATABASE_URL must be a PostgreSQL address');
    expect(read).not.toThrow('secret');
  },
);
