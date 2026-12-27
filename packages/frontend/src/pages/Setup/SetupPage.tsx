import { ACCOUNT_LIMITS, type AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext } from '@tanstack/react-router';
import { AccountForm } from '../../components/AccountForm/AccountForm.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { PrimaryButton } from '../../components/PrimaryButton/PrimaryButton.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { findAccountErrors } from '../../utils/find-account-errors.ts';
import { startSession, type Account } from '../../utils/session.ts';
import { setupQuery } from '../../utils/setup.ts';

// Someone else finished the setup in the meantime, so trying again can't help.
const ALREADY_DONE = 'SETUP_ALREADY_DONE';

/** Creates the first account of a new server, then offers to invite people. */
export function SetupPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { publicUrl } = useRouteContext({ from: '/setup' });
  // Without this, every other page would lead back here.
  const rememberSetupIsDone = () => {
    queryClient.setQueryData(setupQuery(api).queryKey, { needed: false });
  };
  const create = useMutation({
    mutationFn: (details: AccountDetails) => api.post<{ account: Account }>('/auth/setup', details),
    onSuccess: ({ account }) => {
      rememberSetupIsDone();
      startSession(queryClient, api, account);
    },
    onError: (error) => {
      if (isAlreadyDone(error)) rememberSetupIsDone();
    },
  });

  if (create.isSuccess) {
    return (
      <CardLayout
        title="Sisyphus is ready"
        description="Your admin account is set up. Invite people by sending each of them a link."
      >
        <PrimaryButton
          autoFocus
          onClick={() => void navigate({ to: '/members', search: { invite: true }, replace: true })}
        >
          Invite people
        </PrimaryButton>
      </CardLayout>
    );
  }
  return (
    <CardLayout
      title="Create the admin account"
      description="This is the first account on this server. It manages projects and invites everyone else."
    >
      <AccountForm
        findErrors={findAccountErrors}
        mutation={create}
        completeAnswers={[ALREADY_DONE]}
        submitLabel="Create account"
        busyLabel="Creating account…"
      >
        {(errors) => (
          <>
            <TextField label="Name" name="name" autoComplete="name" autoFocus error={errors.name} />
            <TextField
              label="Email"
              name="email"
              type="email"
              autoComplete="username"
              error={errors.email}
            />
            <TextField
              label="Password"
              name="password"
              type="password"
              autoComplete="new-password"
              help={`At least ${ACCOUNT_LIMITS.password.min.toString()} characters`}
              error={errors.password}
            />
            <TextField
              label="Public address"
              readOnly
              value={publicUrl}
              help="Invite links start with this address. To change it, set PUBLIC_URL on the server and restart it."
            />
          </>
        )}
      </AccountForm>
      {isAlreadyDone(create.error) && (
        <Link to="/sign-in" replace className="mt-5 inline-block text-xs font-semibold underline">
          Go to sign-in
        </Link>
      )}
    </CardLayout>
  );
}

function isAlreadyDone(error: Error | null): boolean {
  return error instanceof RequestError && error.code === ALREADY_DONE;
}
