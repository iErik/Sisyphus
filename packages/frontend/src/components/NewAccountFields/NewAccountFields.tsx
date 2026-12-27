import { ACCOUNT_LIMITS, type AccountDetails } from '@sisyphus/shared';
import type { FieldErrors } from '../AccountForm/AccountForm.tsx';
import { TextField } from '../TextField/TextField.tsx';

/** What everyone fills in for a new account. */
export function NewAccountFields({ errors }: { errors: FieldErrors<AccountDetails> }) {
  return (
    <>
      <TextField label="Name" name="name" autoComplete="name" autoFocus error={errors.name} />
      <TextField label="Email" name="email" type="email" autoComplete="username" error={errors.email} />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        help={`At least ${ACCOUNT_LIMITS.password.min.toString()} characters`}
        error={errors.password}
      />
    </>
  );
}
