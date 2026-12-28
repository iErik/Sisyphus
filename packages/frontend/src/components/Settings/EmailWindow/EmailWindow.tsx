import { useMutation, useQueryClient } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import type { FieldErrors } from '../../../utils/field-errors.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { updateAccount, type Account } from '../../../utils/session.ts';
import { AccountForm } from '../../AccountForm/AccountForm.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import { TextField } from '../../TextField/TextField.tsx';
import {
  CurrentPasswordField,
  findCurrentPasswordError,
  WRONG_PASSWORD,
} from '../CurrentPasswordField/CurrentPasswordField.tsx';

const ChangeMyEmail = graphql(`
  mutation ChangeMyEmail($email: String!, $currentPassword: String!) {
    changeMyEmail(email: $email, currentPassword: $currentPassword) {
      name
      email
    }
  }
`);

interface EmailChange {
  email: string;
  currentPassword: string;
}

/** What the windows get that change how someone signs in. */
export interface ChangeWindowProps {
  account: Account;
  /** Runs when someone cancels. */
  onClose: () => void;
  onChanged: () => void;
}

/** Changes the email that someone signs in with. */
export function EmailWindow({ account, onClose, onChanged }: ChangeWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (details: EmailChange) => api.query(ChangeMyEmail, details),
    onSuccess: ({ changeMyEmail }) => {
      updateAccount(queryClient, api, changeMyEmail);
      onChanged();
    },
    // Forgets the password as soon as the window closes.
    gcTime: 0,
  });
  const findErrors = ({ email, currentPassword }: EmailChange): FieldErrors<EmailChange> => ({
    email:
      email.toLowerCase() === account.email
        ? 'This is already your email.'
        : findAccountErrors({ email }).email,
    currentPassword: findCurrentPasswordError(currentPassword),
  });
  return (
    <SmallWindow
      title="Change your email"
      description="You’ll sign in with the new address from now on."
      staysOpen={change.isPending}
      onClose={onClose}
    >
      <div className="mt-5">
        <AccountForm
          findErrors={findErrors}
          mutation={change}
          completeAnswers={['TOO_MANY_ATTEMPTS']}
          fieldAnswers={{
            WRONG_PASSWORD,
            EMAIL_IN_USE: { email: 'Another account uses this email.' },
          }}
          submitLabel="Change email"
          busyLabel="Changing email…"
          onCancel={onClose}
        >
          {(errors) => (
            <>
              <TextField label="New email" name="email" type="email" autoComplete="email" error={errors.email} />
              <CurrentPasswordField email={account.email} error={errors.currentPassword} />
            </>
          )}
        </AccountForm>
      </div>
    </SmallWindow>
  );
}
