import { ACCOUNT_LIMITS, accountDetails, type AccountDetails } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouteContext } from '@tanstack/react-router';
import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { AccountPage } from '../../components/AccountPage/AccountPage.tsx';
import { Button } from '../../components/Button/Button.tsx';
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
  const create = useMutation({
    mutationFn: (details: AccountDetails) => api.post('/auth/setup', details),
    onSuccess: () => {
      queryClient.setQueryData(setupQuery(api).queryKey, { needed: false });
      return navigate({ to: '/', replace: true });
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
    <AccountPage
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
        <Button type="submit" isBusy={create.isPending} busyLabel="Creating account…">
          Create account
        </Button>
      </form>
    </AccountPage>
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
    } else {
      const limit = isTooLong
        ? `At most ${passwordLimits.max.toString()}`
        : `At least ${passwordLimits.min.toString()}`;
      const length = countCharacters(form.get('password'));
      errors.password = `${limit} characters. This one has ${length.toString()}.`;
    }
  }
  return { details: data, errors };
}

/** Counts the way the rules do: an emoji such as 🪨 is one character, although its `length` is 2. */
function countCharacters(value: FormDataEntryValue | null): number {
  return typeof value === 'string' ? Array.from(value).length : 0;
}

function explainFailure(error: Error): string {
  const { code, status = 0 } = error instanceof RequestError ? error : {};
  // Trying again can't help here, so what they typed doesn't matter anymore.
  if (code === 'SETUP_ALREADY_DONE') return error.message;
  const reason =
    code && status >= 500
      ? 'Something went wrong on the server. Its log has the details.'
      : error.message;
  return `${reason} What you typed is still here.`;
}
