import { ACCOUNT_LIMITS, accountDetails, countCharacters, type AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useRouteContext } from '@tanstack/react-router';
import { AccountForm, type FieldErrors } from '../../components/AccountForm/AccountForm.tsx';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { PrimaryButton } from '../../components/PrimaryButton/PrimaryButton.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { findEmailError } from '../../utils/find-email-error.ts';
import { startSession, type Account } from '../../utils/session.ts';
import { setupQuery } from '../../utils/setup.ts';

// Someone else finished the setup in the meantime, so trying again can't help.
const ALREADY_DONE = 'SETUP_ALREADY_DONE';

const { name: nameLimits, password: passwordLimits } = ACCOUNT_LIMITS;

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
        findErrors={findDetailsErrors}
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
              help={`At least ${passwordLimits.min.toString()} characters`}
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

function findDetailsErrors(typed: AccountDetails): FieldErrors<AccountDetails> {
  const errors: FieldErrors<AccountDetails> = {};
  for (const { path, code } of accountDetails.safeParse(typed).error?.issues ?? []) {
    if (path[0] === 'name') {
      const isMissing = code === 'too_small';
      errors.name = isMissing
        ? 'Enter your name'
        : `Use up to ${nameLimits.max.toString()} characters, on one line`;
    } else if (path[0] === 'email') {
      errors.email = findEmailError(typed.email);
    } else if (path[0] === 'password') {
      const limit =
        code === 'too_big'
          ? `At most ${passwordLimits.max.toString()}`
          : `At least ${passwordLimits.min.toString()}`;
      errors.password = `${limit} characters. This one has ${countCharacters(typed.password).toString()}.`;
    }
  }
  return errors;
}
