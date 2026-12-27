import { RequestError, type Api } from './api.ts';

const DEAD_CODES = ['INVITE_UNKNOWN', 'INVITE_USED', 'INVITE_REVOKED', 'INVITE_EXPIRED'] as const;

/** Why an invite link doesn't work. */
export type DeadInviteCode = (typeof DEAD_CODES)[number];

/** Asks whether an invite link works. If it doesn't, this returns why. */
export async function checkInviteLink(api: Api, token: string): Promise<DeadInviteCode | undefined> {
  try {
    await api.post('/auth/invite/check', { token });
    return undefined;
  } catch (error) {
    const code = findDeadInviteCode(error);
    if (!code) throw error;
    return code;
  }
}

/** Why the server refused an invite, if that's what the error is about. */
export function findDeadInviteCode(error: unknown): DeadInviteCode | undefined {
  return error instanceof RequestError ? DEAD_CODES.find((code) => code === error.code) : undefined;
}
