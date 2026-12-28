import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { TextField } from '../../TextField/TextField.tsx';
import { ChangeWindow, type ChangeWindowProps } from '../ChangeWindow/ChangeWindow.tsx';
import { CurrentPasswordField } from '../CurrentPasswordField/CurrentPasswordField.tsx';

const ChangeMyPassword = graphql(`
  mutation ChangeMyPassword($newPassword: String!, $currentPassword: String!) {
    changeMyPassword(newPassword: $newPassword, currentPassword: $currentPassword) {
      email
    }
  }
`);

interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

/** Changes someone's password. The server then ends their sessions on other devices. */
export function PasswordWindow({ account, onClose, onChanged }: ChangeWindowProps) {
  const api = useApi();
  return (
    <ChangeWindow
      title="Change your password"
      description="This signs out your other devices. You stay signed in here."
      submitLabel="Change password"
      busyLabel="Changing password…"
      findErrors={({ newPassword }: PasswordChange) => ({
        newPassword: findAccountErrors({ password: newPassword }).password,
      })}
      send={(details) => api.query(ChangeMyPassword, details)}
      onSent={onChanged}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <CurrentPasswordField email={account.email} error={errors.currentPassword} />
          <TextField
            label="New password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            help={`At least ${ACCOUNT_LIMITS.password.min.toString()} characters`}
            error={errors.newPassword}
          />
        </>
      )}
    </ChangeWindow>
  );
}
