import { ACCOUNT_LIMITS, accountDetails, countCharacters, type AccountDetails } from '@sisyphus/shared';
import type { FieldErrors } from '../components/AccountForm/AccountForm.tsx';

const { name: nameLimits, email: emailLimits, password: passwordLimits } = ACCOUNT_LIMITS;

/** What to show next to details that an account can't have. Checks only the ones it gets. */
export function findAccountErrors(typed: Partial<AccountDetails>): FieldErrors<AccountDetails> {
  const errors: FieldErrors<AccountDetails> = {};
  const { name, email, password } = accountDetails.shape;
  if (typed.name !== undefined) {
    const code = name.safeParse(typed.name).error?.issues[0]?.code;
    if (code === 'too_small') errors.name = 'Enter your name';
    else if (code) errors.name = `Use up to ${nameLimits.max.toString()} characters, on one line`;
  }
  if (typed.email !== undefined) {
    const issues = email.safeParse(typed.email).error?.issues;
    if (issues?.some(({ code }) => code === 'too_big')) {
      errors.email = `Use up to ${emailLimits.max.toString()} characters`;
    } else if (issues) errors.email = 'Enter a full email address, like name@example.com';
  }
  if (typed.password !== undefined && !password.safeParse(typed.password).success) {
    const length = countCharacters(typed.password);
    const limit =
      length > passwordLimits.max
        ? `At most ${passwordLimits.max.toString()}`
        : `At least ${passwordLimits.min.toString()}`;
    errors.password = `${limit} characters. This one has ${length.toString()}.`;
  }
  return errors;
}
