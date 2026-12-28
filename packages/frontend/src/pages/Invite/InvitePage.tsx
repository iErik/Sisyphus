import type { AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext, useRouter } from '@tanstack/react-router';
import { AccountForm } from '../../components/AccountForm/AccountForm.tsx';
import { AlreadySignedIn } from '../../components/AlreadySignedIn/AlreadySignedIn.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { DeadLink, type DeadLinkTexts } from '../../components/DeadLink/DeadLink.tsx';
import { NewAccountFields } from '../../components/NewAccountFields/NewAccountFields.tsx';
import { useApi } from '../../utils/api.ts';
import { findAccountErrors } from '../../utils/find-account-errors.ts';
import { findDeadLinkReason } from '../../utils/links.ts';
import { startSession, type Account } from '../../utils/session.ts';

const FIELD_ANSWERS = {
  EMAIL_IN_USE: { email: 'This email has an account. Sign in, or use another one.' },
};

const DEAD_TEXTS: DeadLinkTexts = {
  EXPIRED: {
    title: 'This invite has expired',
    description: 'Invites only work for a limited time. Ask an admin for a new link.',
  },
  REVOKED: {
    title: 'This invite was revoked',
    description:
      'An admin turned this link off. If you still need an account, ask an admin for a new link.',
  },
  USED: {
    title: 'This invite was already used',
    description:
      'Each link creates one account. If you used it, sign in. If you didn’t, ask an admin for a new link.',
  },
  UNKNOWN: {
    title: 'This link doesn’t work',
    description:
      'Part of it may be missing. Check that you copied the whole link, or ask an admin for a new one.',
  },
};

/** Where an invite link leads: creates an account, or says why it can't. */
export function InvitePage() {
  const { account, link, onSignOut } = useRouteContext({ from: '/invite' });
  if (link.deadReason) {
    return <DeadLink reason={link.deadReason} texts={DEAD_TEXTS} isSignedIn={account !== null} />;
  }
  if (account) {
    return (
      <AlreadySignedIn
        account={account}
        description="This invite creates a new account. To use it, sign out first. The link will still work."
        signOutLabel="Sign out and use the invite"
        onSignOut={onSignOut}
      />
    );
  }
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
      if (findDeadLinkReason(error)) await router.invalidate();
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
