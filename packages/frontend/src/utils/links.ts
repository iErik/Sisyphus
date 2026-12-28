import { RequestError, type Api } from './api.ts';

/** What the server says about a link that works. */
interface LinkAnswers {
  invite: { open: true };
  'reset-link': { account: { email: string } };
}

/** Why an invite or reset link doesn't work. */
export type DeadLinkReason = 'UNKNOWN' | 'USED' | 'REVOKED' | 'EXPIRED';

/** Asks whether an invite or reset link works. If it doesn't, this returns why. */
export async function checkLink<Kind extends keyof LinkAnswers>(
  api: Api,
  kind: Kind,
  token: string,
): Promise<{ deadReason: undefined; answer: LinkAnswers[Kind] } | { deadReason: DeadLinkReason }> {
  try {
    const answer = await api.post<LinkAnswers[Kind]>(`/auth/${kind}/check`, { token });
    return { deadReason: undefined, answer };
  } catch (error) {
    const deadReason = findDeadLinkReason(error);
    if (!deadReason) throw error;
    return { deadReason };
  }
}

/** Why the server refused an invite or reset link, if that's what the error is about. */
export function findDeadLinkReason(error: unknown): DeadLinkReason | undefined {
  if (!(error instanceof RequestError)) return undefined;
  const reason = /^(?:INVITE|RESET_LINK)_(UNKNOWN|USED|REVOKED|EXPIRED)$/.exec(error.code ?? '')?.[1];
  return reason as DeadLinkReason | undefined;
}
