import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { useApi } from '../../../utils/api.ts';
import { canEmailLinksQuery } from '../../../utils/can-email-links.ts';
import { findAccountErrors } from '../../../utils/find-account-errors.ts';
import { Icon } from '../../Icon/Icon.tsx';
import { TextField } from '../../TextField/TextField.tsx';

export interface LinkEmail {
  /** The only address that the link may go to. Without one, someone types it. */
  address?: string;
  help: string;
  /** Emails the link that has this token. */
  send: (token: string, address: string) => Promise<unknown>;
  /** Runs when that failed, maybe because the link stopped working. */
  onFailed: () => void;
}

interface EmailLinkProps extends LinkEmail {
  link: string;
  onChange: (emailing: 'not-yet' | 'busy' | 'done') => void;
}

/** Emails a link, once. Shows nothing if the server can't, or doesn't say whether it can. */
export function EmailLink({ address, help, send, onFailed, link, onChange }: EmailLinkProps) {
  const canEmail = useQuery(canEmailLinksQuery(useApi())).data?.canEmailLinks;
  const fieldRef = useRef<HTMLInputElement>(null);
  // Known at once, unlike `isPending`, so that two quick presses send only one email.
  const isSendingRef = useRef(false);
  const [typed, setTyped] = useState(address ?? '');
  const [typedError, setTypedError] = useState<string>();
  const email = useMutation({
    // Keeps the link and the address out of the cache: no variables, and nothing stays after the window closes.
    gcTime: 0,
    mutationFn: async () => {
      await send(new URL(link).hash.slice(1), typed);
    },
    onSettled: (_, error) => {
      isSendingRef.current = false;
      onChange(error ? 'not-yet' : 'done');
      if (error) onFailed();
    },
  });
  if (!canEmail) return null;

  const { isPending, isSuccess } = email;
  const canSend = typed !== '' && !isPending && !isSuccess;
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSend || isSendingRef.current) return;
    const { email: error } = findAccountErrors({ email: typed });
    // Shows the error first, so that a screen reader finds it when it gets to the field.
    flushSync(() => {
      setTypedError(error);
    });
    if (error) {
      fieldRef.current?.focus();
      return;
    }
    isSendingRef.current = true;
    onChange('busy');
    email.mutate();
  };

  return (
    <form noValidate className="mt-5" onSubmit={submit}>
      <TextField
        ref={fieldRef}
        label="Email it (optional)"
        type="email"
        autoComplete="off"
        placeholder="name@example.com"
        value={typed}
        readOnly={address !== undefined || isPending || isSuccess}
        onChange={({ target }) => {
          setTyped(target.value);
        }}
        help={isSuccess ? 'Sent. If it doesn’t arrive, copy the link instead.' : help}
        error={typedError ?? email.error?.message}
        button={
          <button
            type="submit"
            aria-disabled={!canSend}
            className={`flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-menu-highlight px-3.5 font-semibold outline-offset-2 outline-primary focus-visible:outline-2 ${canSend || isSuccess ? 'text-primary' : 'text-disabled'}`}
          >
            {isSuccess && <Icon name="check" />}
            {isPending && 'Sending…'}
            {isSuccess && 'Sent'}
            {email.isError && 'Try again'}
            {email.isIdle && 'Send'}
          </button>
        }
      />
    </form>
  );
}
