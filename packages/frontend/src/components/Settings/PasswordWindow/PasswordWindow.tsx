import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { useMutation } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import type { FieldErrors } from '../../../utils/field-errors.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { AccountForm } from '../../AccountForm/AccountForm.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import { TextField } from '../../TextField/TextField.tsx';
import {
  CurrentPasswordField,
  findCurrentPasswordError,
  WRONG_PASSWORD,
} from '../CurrentPasswordField/CurrentPasswordField.tsx';
import type { ChangeWindowProps } from '../EmailWindow/EmailWindow.tsx';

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
  const change = useMutation({
    mutationFn: (details: PasswordChange) => api.query(ChangeMyPassword, details),
    onSuccess: onChanged,
    // Forgets the passwords as soon as the window closes.
    gcTime: 0,
  });
  return (
    <SmallWindow
      title="Change your password"
      description="This signs out your other devices. You stay signed in here."
      staysOpen={change.isPending}
      onClose={onClose}
    >
      <div className="mt-5">
        <AccountForm
          findErrors={findErrors}
          mutation={change}
          completeAnswers={['TOO_MANY_ATTEMPTS']}
          fieldAnswers={{ WRONG_PASSWORD }}
          submitLabel="Change password"
          busyLabel="Changing password…"
          onCancel={onClose}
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
        </AccountForm>
      </div>
    </SmallWindow>
  );
}

function findErrors({ currentPassword, newPassword }: PasswordChange): FieldErrors<PasswordChange> {
  return {
    currentPassword: findCurrentPasswordError(currentPassword),
    newPassword: findAccountErrors({ password: newPassword }).password,
  };
}
