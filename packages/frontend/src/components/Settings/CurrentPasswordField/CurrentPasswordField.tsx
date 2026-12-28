import { TextField } from '../../TextField/TextField.tsx';

interface CurrentPasswordFieldProps {
  /** Whose password it is. */
  email: string;
  error: string | undefined;
}

/** Asks for the password that someone signs in with now. */
export function CurrentPasswordField({ email, error }: CurrentPasswordFieldProps) {
  return (
    <>
      {/* Tells password managers whose password this is. It has no name, so the form doesn't send it. */}
      <input hidden readOnly type="email" autoComplete="username" value={email} />
      <TextField
        label="Current password"
        name="currentPassword"
        type="password"
        autoComplete="current-password"
        error={error}
      />
    </>
  );
}

/** What to show next to the field when it's still empty. */
export function findCurrentPasswordError(typed: string): string | undefined {
  return typed === '' ? 'Enter your current password' : undefined;
}

/** What the server's answer about this password shows next to the field. */
export const WRONG_PASSWORD = { currentPassword: 'This isn’t your current password.' };
