import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { updateAccount, type Account } from '../../../utils/session.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { TextField } from '../../TextField/TextField.tsx';

const ChangeMyName = graphql(`
  mutation ChangeMyName($name: String!) {
    changeMyName(name: $name) {
      name
      email
    }
  }
`);

const CHANGE_KEY = ['change-my-name'];

/** Your name, which everyone sees. */
export function ProfileSection({ account }: { account: Account }) {
  const api = useApi();
  const queryClient = useQueryClient();
  // Empty until someone types, so that the field follows a change in another tab.
  const [typed, setTyped] = useState<string>();
  const [error, setError] = useState<string>();
  const fieldRef = useRef<HTMLInputElement>(null);
  const change = useMutation({
    mutationKey: CHANGE_KEY,
    mutationFn: async (name: string) => {
      const { changeMyName } = await api.query(ChangeMyName, { name });
      updateAccount(queryClient, api, changeMyName);
      // Keeps what someone typed in the meantime.
      setTyped((current) => (current === name ? undefined : current));
    },
  });
  // Also when someone left the page meanwhile and came back.
  const isSaving = useIsMutating({ mutationKey: CHANGE_KEY }) > 0;
  const isChanged = typed !== undefined && typed.trim() !== account.name;
  const isSaved = change.isSuccess && typed === undefined;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Asks the client, because `isSaving` only knows about a first click after the next render.
    if (!isChanged || queryClient.isMutating({ mutationKey: CHANGE_KEY }) > 0) return;
    const found = findAccountErrors({ name: typed }).name;
    change.reset();
    // Shows the error first, so that a screen reader finds it when it gets to the field.
    flushSync(() => {
      setError(found);
    });
    if (found) fieldRef.current?.focus();
    else change.mutate(typed);
  };

  return (
    <PageSection title="Profile" description="How everyone here sees you." contents="form">
      <form noValidate className="grid grid-cols-1 gap-6" onSubmit={submit}>
        <TextField
          ref={fieldRef}
          label="Name"
          name="name"
          autoComplete="name"
          value={typed ?? account.name}
          onChange={({ target }) => {
            setTyped(target.value);
            setError(undefined);
            if (change.isError) change.reset();
          }}
          error={error}
          {...(isSaved && { help: 'Saved' })}
        />
        {change.error && isChanged && <Notice kind="error" message={change.error.message} />}
        <div className="flex justify-end">
          <Button type="submit" look="main" isBusy={!isChanged || isSaving}>
            {isSaving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </PageSection>
  );
}
