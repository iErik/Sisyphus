import { expect, test } from 'vitest';
import { readSessionCookie } from './auth.ts';

function withCookies(...cookies: string[]) {
  return new Headers(cookies.map((cookie): [string, string] => ['set-cookie', cookie]));
}

test.each(['sisyphus.session_token', '__Secure-sisyphus.session_token'])(
  'finds the session in %s, wherever it is among the cookies',
  (name) => {
    const cookie = `${name}=abc.d%2Be%3D; Path=/`;
    const headers = withCookies('sisyphus.session_data=other; Path=/', cookie);
    expect(readSessionCookie(headers)).toEqual({ cookie, token: 'abc.d+e=' });
  },
);

test('reads a cookie without any attributes', () => {
  expect(readSessionCookie(withCookies('sisyphus.session_token=abc')).token).toBe('abc');
});

test.each([
  ['no cookies', []],
  ['only other cookies', ['sisyphus.session_data=abc', 'other.session_token=abc']],
  ['an empty session', ['sisyphus.session_token=; Max-Age=0']],
])('fails when there are %s', (_, cookies) => {
  expect(() => readSessionCookie(withCookies(...cookies))).toThrow('did not create a session');
});
