import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLocation, useRouteContext, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { AccountForm } from '../../components/AccountForm/AccountForm.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { Notice } from '../../components/Notice/Notice.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { useApi } from '../../utils/api.ts';
import type { FieldErrors } from '../../utils/field-errors.ts';
import { findAccountErrors } from '../../utils/find-account-errors.ts';
import { startSession, type Account } from '../../utils/session.ts';

interface Credentials {
  email: string;
  password: string;
}

export function SignInPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { lastSession } = useRouteContext({ from: '/sign-in' });
  const isPasswordChanged = useLocation({ select: ({ state }) => state.isPasswordChanged });
  const signIn = useMutation({
    mutationFn: (credentials: Credentials) => api.post<{ account: Account }>('/auth/sign-in', credentials),
    onSuccess: ({ account }) => {
      startSession(queryClient, api, account);
      // The router now finds someone signed in, and opens the page they wanted.
      return router.invalidate();
    },
  });
  return (
    <CardLayout title="Sign in" description="No account yet? Ask an admin for an invite link.">
      <div className="grid grid-cols-1 gap-5">
        {isPasswordChanged ? (
          <Notice kind="info" message="Your password was changed. Sign in with the new one." />
        ) : (
          lastSession === 'ended' && (
            <Notice kind="info" message="Your session has ended. Sign in to continue." />
          )
        )}
        <AccountForm
          findErrors={findCredentialsErrors}
          mutation={signIn}
          completeAnswers={['WRONG_CREDENTIALS', 'TOO_MANY_ATTEMPTS']}
          submitLabel="Sign in"
          busyLabel="Signing in…"
        >
          {(errors) => (
            <>
              <TextField
                label="Email"
                name="email"
                type="email"
                autoComplete="username"
                autoFocus
                error={errors.email}
              />
              <TextField
                label="Password"
                name="password"
                type="password"
                autoComplete="current-password"
                error={errors.password}
              />
            </>
          )}
        </AccountForm>
        <ForgotPassword />
      </div>
    </CardLayout>
  );
}

function ForgotPassword() {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={isOpen}
        className="justify-self-center rounded-full px-2 text-xs font-semibold outline-primary focus-visible:outline-2"
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        Forgot your password?
      </button>
      {isOpen && (
        <Notice
          kind="info"
          message="Ask an admin for a reset link. If no admin can sign in, whoever runs the server can create one there."
        />
      )}
    </>
  );
}

function findCredentialsErrors({ email, password }: Credentials): FieldErrors<Credentials> {
  return {
    email: findAccountErrors({ email }).email,
    password: password === '' ? 'Enter your password' : undefined,
  };
}
