import { expect, test, vi } from 'vitest';
import { RequestError, type Api } from './api.ts';
import { checkLink, findDeadLinkReason } from './links.ts';

const post = vi.fn<(path: string, body?: unknown) => Promise<unknown>>();
const api = { post } as unknown as Api;
const refusal = (code: string) => new RequestError('refused', 'No.', { code });

test.each([
  ['invite', { open: true }],
  ['reset-link', { account: { email: 'ada@example.com' } }],
] as const)('sends the token in the body, and passes on what the server says: %s', async (kind, answer) => {
  post.mockResolvedValueOnce(answer);
  await expect(checkLink(api, kind, 'secret')).resolves.toEqual({ deadReason: undefined, answer });
  expect(post).toHaveBeenLastCalledWith(`/auth/${kind}/check`, { token: 'secret' });
});

test.each(['UNKNOWN', 'USED', 'REVOKED', 'EXPIRED'])('says why a link of either kind doesn’t work: %s', async (reason) => {
  post.mockRejectedValueOnce(refusal(`INVITE_${reason}`));
  await expect(checkLink(api, 'invite', 'secret')).resolves.toEqual({ deadReason: reason });
  expect(findDeadLinkReason(refusal(`RESET_LINK_${reason}`))).toBe(reason);
});

test.each([
  ['another code', refusal('TOO_MANY_ATTEMPTS')],
  ['a code that ends the same', refusal('OTHER_INVITE_USED')],
  ['a code that starts the same', refusal('INVITE_USED_UP')],
  ['an unreachable server', new RequestError('unreachable', 'No.')],
  ['a mistake in our code', Object.assign(new TypeError(), { code: 'INVITE_USED' })],
])('passes on any other error: %s', async (_, error) => {
  post.mockRejectedValueOnce(error);
  await expect(checkLink(api, 'invite', 'secret')).rejects.toBe(error);
});
