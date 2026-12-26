import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { expect, test } from 'vitest';
import { readConfig } from './config.ts';

const DATABASE_URL = 'postgres://user:secret@localhost:5432/sisyphus';
const PUBLIC_URL = 'https://sisyphus.example.com';
const AUTH_SECRET = 'a-secret-that-only-these-tests-use';
const required = { DATABASE_URL, PUBLIC_URL, AUTH_SECRET };

test('reads the settings', () => {
  expect(readConfig({ ...required, PORT: '8080', TRUSTED_PROXIES: '172.20.0.2, 10.0.0.0/8,fd00::/8' })).toEqual({
    databaseUrl: DATABASE_URL,
    port: 8080,
    publicUrl: PUBLIC_URL,
    authSecret: AUTH_SECRET,
    trustedProxies: ['172.20.0.2', '10.0.0.0/8', 'fd00::/8'],
    isDevelopment: false,
  });
});

test('uses port 3000 by default', () => {
  expect(readConfig(required).port).toBe(3000);
});

test.each([
  ['development', true],
  ['production', false],
])('knows whether %j is development', (NODE_ENV, expected) => {
  expect(readConfig({ ...required, NODE_ENV }).isDevelopment).toBe(expected);
});

test('names every variable that is missing or invalid', () => {
  expect(() => readConfig({ PORT: 'http' })).toThrow(
    'Invalid configuration: DATABASE_URL is missing; PORT must be a port number; PUBLIC_URL is missing; AUTH_SECRET is missing',
  );
});

test.each(['', '0', '65536', '-1', '80.5'])('rejects %j as a port', (PORT) => {
  expect(() => readConfig({ ...required, PORT })).toThrow('PORT must be');
});

test.each(['mysql://user:secret@localhost/db', 'user:secret@localhost', ''])(
  'rejects %j as a database without showing it',
  (invalid) => {
    const read = () => readConfig({ ...required, DATABASE_URL: invalid });
    expect(read).toThrow('DATABASE_URL must be a PostgreSQL address');
    expect(read).not.toThrow('secret');
  },
);

test.each([
  ['https://sisyphus.example.com/', 'https://sisyphus.example.com'],
  ['HTTPS://Sisyphus.Example.com:443', 'https://sisyphus.example.com'],
  ['http://localhost:5173', 'http://localhost:5173'],
])('reads the public address %s as %s', (value, expected) => {
  expect(readConfig({ ...required, PUBLIC_URL: value }).publicUrl).toBe(expected);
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
  const read = () => readConfig({ ...required, PUBLIC_URL: invalid });
  expect(read).toThrow('PUBLIC_URL must be the address where people open Sisyphus');
  expect(read).not.toThrow('secret');
});

test.each(['', 'only-31-characters-of-a-secret-'])('rejects %j as AUTH_SECRET without showing it', (invalid) => {
  const read = () => readConfig({ ...required, AUTH_SECRET: invalid });
  expect(read).toThrow(/^Invalid configuration: AUTH_SECRET must have at least 32 characters$/);
});

test('accepts the settings in .env.example only in development', () => {
  const example = parseEnv(readFileSync(new URL('../../../../.env.example', import.meta.url), 'utf8'));
  expect(readConfig({ ...example, NODE_ENV: 'development' }).authSecret).toBe(example.AUTH_SECRET);
  for (const NODE_ENV of ['production', undefined]) {
    const read = () => readConfig({ ...example, NODE_ENV });
    expect(read).toThrow(/^Invalid configuration: AUTH_SECRET is the public one .* run: head -c 32/);
    expect(read).not.toThrow(example.AUTH_SECRET);
  }
});

test('reads where the built web UI is', () => {
  expect(readConfig({ ...required, WEB_UI_FOLDER: '/web-ui' }).webUiFolder).toBe('/web-ui');
});

test.each([undefined, '', ' '])('trusts no proxies when TRUSTED_PROXIES is %j', (TRUSTED_PROXIES) => {
  expect(readConfig({ ...required, TRUSTED_PROXIES }).trustedProxies).toEqual([]);
});

test.each(['caddy', '10.0.0.1:80', '10.0.0.0/33', '10.0.0.0/', '10.0.0.1 10.0.0.2', 'fd00::/129', '::ffff:10.0.0.0/104', '10.0.0.1, *'])(
  'rejects %j as TRUSTED_PROXIES',
  (TRUSTED_PROXIES) => {
    expect(() => readConfig({ ...required, TRUSTED_PROXIES })).toThrow('TRUSTED_PROXIES must be IP addresses');
  },
);
