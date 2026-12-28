import { ACCOUNT_LIMITS } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouteContext, useRouter } from '@tanstack/react-router';
import { AccountForm } from '../../components/AccountForm/AccountForm.tsx';
import { AlreadySignedIn } from '../../components/AlreadySignedIn/AlreadySignedIn.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { DeadLink, type DeadLinkTexts } from '../../components/DeadLink/DeadLink.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { useApi } from '../../utils/api.ts';
import { findAccountErrors } from '../../utils/find-account-errors.ts';
import { findDeadLinkReason } from '../../utils/links.ts';
import { refreshSession } from '../../utils/session.ts';

const DEAD_TEXTS: DeadLinkTexts = {
  EXPIRED: {
    title: 'This link has expired',
    description: 'Reset links last 24 hours. Ask the person who sent it for a new one.',
  },
  REVOKED: {
    title: 'This link was revoked',
    description:
      'An admin turned it off or created a newer one. Use the newest link you have, or ask for another.',
  },
  USED: {
    title: 'This link was already used',
    description:
      'Each link works once. Sign in with the new password. If you didn’t set one, tell an admin and ask for a new link.',
  },
  UNKNOWN: {
    title: 'This link doesn’t work',
    description:
      'Part of it may be missing. Check that you copied the whole link, or ask the person who sent it for a new one.',
  },
};

/** Where a reset link leads: sets a new password, or says why it can't. */
export function ResetPage() {
  const { link, token, account, onSignOut } = useRouteContext({ from: '/reset' });
  if (link.deadReason) {
    return <DeadLink reason={link.deadReason} texts={DEAD_TEXTS} isSignedIn={account !== null} />;
  }
  const { email } = link.answer.account;
  // Someone who is signed in can have forgotten the password of that same account.
  if (account && account.email !== email) {
    return (
      <AlreadySignedIn
        account={account}
        description={`This link sets a new password for ${email}. To use it, sign out first. The link will still work.`}
        signOutLabel="Sign out and use the link"
        onSignOut={onSignOut}
      />
    );
  }
  return <ResetForm key={token} token={token} email={email} />;
}

/** Takes the place of the page while the server takes long to check the link. */
export function CheckingResetLink() {
  return <CardLayout title="Checking your link…" description="This should only take a moment." />;
}

function ResetForm({ token, email }: { token: string; email: string }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  // The page still works if this fails, because the router then asks who is signed in.
  const checkWhoIsSignedIn = () => refreshSession(queryClient, api).catch(() => undefined);
  const save = useMutation({
    mutationFn: ({ password }: { password: string }) =>
      api.post('/auth/reset-link/use', { token, password }),
    onSuccess: async () => {
      await checkWhoIsSignedIn();
      // Another link can have opened in this tab in the meantime.
      if (router.state.location.hash !== token) return router.invalidate();
      // Also takes the token out of the address and the way back.
      return navigate({ to: '/sign-in', state: { isPasswordChanged: true }, replace: true });
    },
    onError: async (error) => {
      if (!findDeadLinkReason(error)) return;
      // The link stopped working in the meantime, and checking it again shows why. If it was used
      // here and only the answer got lost, that ended the session too.
      await checkWhoIsSignedIn();
      await router.invalidate();
    },
    // Otherwise, the cache would keep the password after the form is gone.
    gcTime: 0,
  });
  return (
    <CardLayout
      title="Set a new password"
      description="Saving signs this account out everywhere. You’ll then sign in with the new password."
    >
      <AccountForm
        findErrors={findAccountErrors}
        mutation={save}
        completeAnswers={['TOO_MANY_ATTEMPTS']}
        submitLabel="Save new password"
        busyLabel="Saving new password…"
      >
        {(errors) => (
          <>
            {/* Also tells password managers whose password this is. Without a name, the form doesn't send it. */}
            <TextField label="Account" type="email" autoComplete="username" readOnly value={email} />
            <TextField
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              autoFocus
              help={`At least ${ACCOUNT_LIMITS.password.min.toString()} characters`}
              error={errors.password}
            />
          </>
        )}
      </AccountForm>
    </CardLayout>
  );
}
