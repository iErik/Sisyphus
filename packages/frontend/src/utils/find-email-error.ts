import { ACCOUNT_LIMITS, accountDetails } from '@sisyphus/shared';

/** What to show next to an email that can't belong to an account. */
export function findEmailError(email: string): string | undefined {
  const { error } = accountDetails.shape.email.safeParse(email);
  if (!error) return undefined;
  return error.issues.some(({ code }) => code === 'too_big')
    ? `Use up to ${ACCOUNT_LIMITS.email.max.toString()} characters`
    : 'Enter a full email address, like name@example.com';
}
