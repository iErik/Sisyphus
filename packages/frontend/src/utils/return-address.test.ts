import { expect, test } from 'vitest';
import { readReturnAddress } from './return-address.ts';

test.each([
  '/',
  '/projects/SIS?view=board',
  '/a%2F%2Fb',
  '/@evil.example',
  '/search?next=//evil.example',
  '/sign-in-methods',
])('keeps %s', (address) => {
  expect(readReturnAddress(address)).toBe(address);
});

test('leaves out what is after the "#"', () => {
  expect(readReturnAddress('/projects#secret')).toBe('/projects');
});

test.each([
  // Other websites.
  'https://evil.example',
  '//evil.example',
  '//evil.example/projects',
  '///evil.example',
  '//sisyphus.invalid/projects',
  '/\\sisyphus.invalid/projects',
  '/\\evil.example',
  '\\\\evil.example',
  '/%2Fevil.example',
  '/%5Cevil.example',
  '%2F%2Fevil.example',
  '/.//evil.example',
  '/a/..//evil.example',
  '/%2e//evil.example',
  '/.\\\\evil.example',
  // Browsers drop these control characters.
  '/\t/evil.example',
  '/\n/evil.example',
  '/\t/sisyphus.invalid/projects',
  '\0//evil.example',
  ' //evil.example',
  '/%09/evil.example',
  '/%0A/evil.example',
  '/%0d/evil.example',
  // Code.
  'javascript:alert(1)',
  'java\tscript:alert(1)',
  'data:text/html,hello',
  // Pages from before signing in.
  '/sign-in',
  '/sign-in/?return=/projects',
  '/Sign-In',
  '/%73ign-in',
  '/a/../setup',
  '/setup#a',
  // Not an address.
  'projects',
  '/%',
  '',
  7,
  undefined,
  ['/projects'],
])('replaces %j with the start page', (address) => {
  expect(readReturnAddress(address)).toBe('/');
});
