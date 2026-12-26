import { ACCOUNT_LIMITS, accountDetails, countCharacters, type AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { CardLayout } from '../../components/CardLayout/CardLayout.tsx';
import { PrimaryButton } from '../../components/PrimaryButton/PrimaryButton.tsx';
import { ErrorNotice } from '../../components/ErrorNotice/ErrorNotice.tsx';
import { TextField } from '../../components/TextField/TextField.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { setupQuery } from '../../utils/setup.ts';

type FieldErrors = Partial<Record<keyof AccountDetails, string>>;

const { name: nameLimits, password: passwordLimits } = ACCOUNT_LIMITS;

/** Creates the first account of a new server, then opens the app. */
export function SetupPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { publicUrl } = useRouteContext({ from: '/setup' });
  const [errors, setErrors] = useState<FieldErrors>({});
  // Without this, every other page would lead back here.
  const rememberSetupIsDone = () => {
    queryClient.setQueryData(setupQuery(api).queryKey, { needed: false });
  };
  const create = useMutation({
    mutationFn: (details: AccountDetails) => api.post('/auth/setup', details),
    onSuccess: () => {
      rememberSetupIsDone();
      return navigate({ to: '/', replace: true });
    },
    onError: (error) => {
      if (isAlreadyDone(error)) rememberSetupIsDone();
    },
  });

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Asks the client, because `create` only knows about a first click after the next render.
    if (queryClient.isMutating() > 0) return;
    const form = event.currentTarget;
    const { details, errors: found } = readDetails(new FormData(form));
    create.reset();
    // Shows the errors first, so that a screen reader finds them when it gets to the field.
    flushSync(() => {
      setErrors(found);
    });
    if (details) create.mutate(details);
    else form.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus();
  };

  return (
    <CardLayout
      title="Create the admin account"
      description="This is the first account on this server. It manages projects and invites everyone else."
    >
      <form noValidate className="grid grid-cols-1 gap-5" onSubmit={submit}>
        <div className={`grid grid-cols-1 gap-5 ${create.isPending ? 'opacity-50' : ''}`}>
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
        </div>
        {create.error && <ErrorNotice message={explainFailure(create.error)} />}
        <PrimaryButton type="submit" isBusy={create.isPending} busyLabel="Creating account…">
          Create account
        </PrimaryButton>
      </form>
    </CardLayout>
  );
}

function readDetails(form: FormData): { details?: AccountDetails | undefined; errors: FieldErrors } {
  const { data, error } = accountDetails.safeParse(Object.fromEntries(form));
  const errors: FieldErrors = {};
  for (const { path, code } of error?.issues ?? []) {
    const isTooLong = code === 'too_big';
    if (path[0] === 'name') {
      const isMissing = code === 'too_small';
      errors.name = isMissing
        ? 'Enter your name'
        : `Use up to ${nameLimits.max.toString()} characters, on one line`;
    } else if (path[0] === 'email') {
      errors.email = isTooLong
        ? `Use up to ${ACCOUNT_LIMITS.email.max.toString()} characters`
        : 'Enter a full email address, like name@example.com';
    } else if (path[0] === 'password') {
      const limit = isTooLong
        ? `At most ${passwordLimits.max.toString()}`
        : `At least ${passwordLimits.min.toString()}`;
      const password = form.get('password');
      const length = typeof password === 'string' ? countCharacters(password) : 0;
      errors.password = `${limit} characters. This one has ${length.toString()}.`;
    }
  }
  return { details: data, errors };
}

/** Whether someone else finished the setup in the meantime. */
function isAlreadyDone(error: Error): boolean {
  return error instanceof RequestError && error.code === 'SETUP_ALREADY_DONE';
}

function explainFailure(error: Error): string {
  // Trying again can't help here, so what they typed doesn't matter anymore.
  if (isAlreadyDone(error)) return error.message;
  const { code, status = 0 } = error instanceof RequestError ? error : {};
  const reason =
    code && status >= 500
      ? 'Something went wrong on the server. Its log has the details.'
      : error.message;
  return `${reason} What you typed is still here.`;
}
