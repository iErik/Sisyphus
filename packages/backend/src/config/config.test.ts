import { expect, test } from 'vitest';
import { readConfig } from './config.ts';

const DATABASE_URL = 'postgres://user:secret@localhost:5432/sisyphus';
const PUBLIC_URL = 'https://sisyphus.example.com';

test('reads the settings', () => {
  expect(readConfig({ DATABASE_URL, PUBLIC_URL, PORT: '8080' })).toEqual({
    databaseUrl: DATABASE_URL,
    port: 8080,
    publicUrl: PUBLIC_URL,
    isDevelopment: false,
  });
});

test('uses port 3000 by default', () => {
  expect(readConfig({ DATABASE_URL, PUBLIC_URL }).port).toBe(3000);
});

test.each([
  ['development', true],
  ['production', false],
])('knows whether %j is development', (NODE_ENV, expected) => {
  expect(readConfig({ DATABASE_URL, PUBLIC_URL, NODE_ENV }).isDevelopment).toBe(expected);
});

test('names every variable that is missing or invalid', () => {
  expect(() => readConfig({ PORT: 'http' })).toThrow(
    'Invalid configuration: DATABASE_URL is missing; PORT must be a port number; PUBLIC_URL is missing',
  );
});

test.each(['', '0', '65536', '-1', '80.5'])('rejects %j as a port', (PORT) => {
  expect(() => readConfig({ DATABASE_URL, PUBLIC_URL, PORT })).toThrow('PORT must be');
});

test.each(['mysql://user:secret@localhost/db', 'user:secret@localhost', ''])(
  'rejects %j as a database without showing it',
  (invalid) => {
    const read = () => readConfig({ DATABASE_URL: invalid, PUBLIC_URL });
    expect(read).toThrow('DATABASE_URL must be a PostgreSQL address');
    expect(read).not.toThrow('secret');
  },
);

test.each([
  ['https://sisyphus.example.com/', 'https://sisyphus.example.com'],
  ['HTTPS://Sisyphus.Example.com:443', 'https://sisyphus.example.com'],
  ['http://localhost:5173', 'http://localhost:5173'],
])('reads the public address %s as %s', (value, expected) => {
  expect(readConfig({ DATABASE_URL, PUBLIC_URL: value }).publicUrl).toBe(expected);
});

test.each([
  '',
  'sisyphus.example.com',
  'localhost:5173',
  'ftp://secret.example.com',
  'https://secret.example.com/path',
  'https://secret.example.com/?query',
  'https://user:secret@example.com',
])('rejects %j as the public address without showing it', (invalid) => {
  const read = () => readConfig({ DATABASE_URL, PUBLIC_URL: invalid });
  expect(read).toThrow('PUBLIC_URL must be the address where people open Sisyphus');
  expect(read).not.toThrow('secret');
});
