import { useQueryClient } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { updateAccount } from '../../../utils/session.ts';
import { TextField } from '../../TextField/TextField.tsx';
import { ChangeWindow, type ChangeWindowProps } from '../ChangeWindow/ChangeWindow.tsx';
import { CurrentPasswordField } from '../CurrentPasswordField/CurrentPasswordField.tsx';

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

/** Changes the email that someone signs in with. */
export function EmailWindow({ account, onClose, onChanged }: ChangeWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  return (
    <ChangeWindow
      title="Change your email"
      description="You’ll sign in with the new address from now on."
      submitLabel="Change email"
      busyLabel="Changing email…"
      findErrors={({ email }: EmailChange) =>
        email.toLowerCase() === account.email
          ? { email: 'This is already your email.' }
          : findAccountErrors({ email })
      }
      fieldAnswers={{ EMAIL_IN_USE: { email: 'Another account uses this email.' } }}
      send={(details) => api.query(ChangeMyEmail, details)}
      onSent={({ changeMyEmail }) => {
        updateAccount(queryClient, api, changeMyEmail);
        onChanged();
      }}
      onClose={onClose}
    >
      {(errors) => (
        <>
          <TextField label="New email" name="email" type="email" autoComplete="email" error={errors.email} />
          <CurrentPasswordField email={account.email} error={errors.currentPassword} />
        </>
      )}
    </ChangeWindow>
  );
}
