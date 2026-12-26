import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouteContext, useRouter } from '@tanstack/react-router';
import { AccountForm, type FieldErrors } from '../../components/AccountForm/AccountForm.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { Notice } from '../../components/Notice/Notice.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { useApi } from '../../utils/api.ts';
import { findEmailError } from '../../utils/find-email-error.ts';
import { sessionQuery, type Session } from '../../utils/session.ts';

interface Credentials {
  email: string;
  password: string;
}

export function SignInPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { hasSessionEnded } = useRouteContext({ from: '/sign-in' });
  const signIn = useMutation({
    mutationFn: (credentials: Credentials) => api.post<Session>('/auth/sign-in', credentials),
    onSuccess: ({ account }) => {
      queryClient.setQueryData(sessionQuery(api).queryKey, { account });
      // The router now finds someone signed in, and opens the page they wanted.
      return router.invalidate();
    },
  });
  return (
    <CardLayout title="Sign in" description="No account yet? Ask an admin for an invite link.">
      <div className="grid grid-cols-1 gap-5">
        {hasSessionEnded && (
          <Notice kind="info" message="Your session has ended. Sign in to continue." />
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
      </div>
    </CardLayout>
  );
}

function findCredentialsErrors({ email, password }: Credentials): FieldErrors<Credentials> {
  return {
    email: findEmailError(email),
    password: password === '' ? 'Enter your password' : undefined,
  };
}
