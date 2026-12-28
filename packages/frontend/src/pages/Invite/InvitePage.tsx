import type { AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router';
import { AccountForm } from '../../components/AccountForm/AccountForm.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { AlreadySignedIn } from '../../components/Invite/AlreadySignedIn/AlreadySignedIn.tsx';
import { DeadInvite } from '../../components/Invite/DeadInvite/DeadInvite.tsx';
import { NewAccountFields } from '../../components/NewAccountFields/NewAccountFields.tsx';
import { useApi } from '../../utils/api.ts';
import { findAccountErrors } from '../../utils/find-account-errors.ts';
import { findDeadInviteCode } from '../../utils/invite-links.ts';
import { startSession, type Account } from '../../utils/session.ts';

const FIELD_ANSWERS = {
  EMAIL_IN_USE: { email: 'This email has an account. Sign in, or use another one.' },
};

/** Where an invite link leads: creates an account, or says why it can't. */
export function InvitePage() {
  const { account, deadInviteCode, onSignOut } = useRouteContext({ from: '/invite' });
  if (deadInviteCode) {
    return <DeadInvite key={deadInviteCode} code={deadInviteCode} isSignedIn={account !== null} />;
  }
  if (account) return <AlreadySignedIn account={account} onSignOut={onSignOut} />;
  return <InviteForm />;
}

/** Takes the place of the page while the server takes long to check the invite. */
export function CheckingInvite() {
  return <CardLayout title="Checking your invite…" description="This should only take a moment." />;
}

function InviteForm() {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  const accept = useMutation({
    mutationFn: (details: AccountDetails) => {
      // Reads the token only now, because another link can have opened in this tab.
      const token = router.state.location.hash;
      return api.post<{ account: Account }>('/auth/invite/accept', { ...details, token });
    },
    onSuccess: ({ account }) => {
      startSession(queryClient, api, account);
      // Also takes the token out of the address and the way back.
      return navigate({ to: '/', replace: true });
    },
    onError: async (error) => {
      // The invite stopped working in the meantime. Checking it again shows why.
      if (findDeadInviteCode(error)) await router.invalidate();
    },
  });
  return (
    <CardLayout
      title="Create your account"
      description="You’ve been invited to Sisyphus. You’ll be signed in as soon as your account is created."
    >
      <AccountForm
        findErrors={findAccountErrors}
        mutation={accept}
        completeAnswers={[]}
        fieldAnswers={FIELD_ANSWERS}
        submitLabel="Create account"
        busyLabel="Creating account…"
      >
        {(errors) => <NewAccountFields errors={errors} />}
      </AccountForm>
      <p className="mt-5 text-center text-xs text-muted">
        Already have an account?{' '}
        <Link to="/sign-in" className="font-semibold text-primary underline">
          Sign in
        </Link>
      </p>
    </CardLayout>
  );
}
