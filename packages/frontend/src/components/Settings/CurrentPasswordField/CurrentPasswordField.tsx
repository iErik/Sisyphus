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
