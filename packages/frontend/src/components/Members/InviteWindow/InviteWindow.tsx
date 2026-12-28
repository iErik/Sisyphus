import { INVITE_LIMITS, inviteNote } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import type { CreateInviteMutation, Role } from '../../../graphql/graphql.ts';
import { graphql } from '../../../graphql/index.ts';
import { useApi } from '../../../utils/api.ts';
import { addDays, formatDay } from '../../../utils/dates.ts';
import { invitesQuery, listInvite } from '../../../utils/invites.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import { TextField } from '../../TextField/TextField.tsx';
import { ExpiryField } from '../ExpiryField/ExpiryField.tsx';
import { OneTimeLink } from '../OneTimeLink/OneTimeLink.tsx';
import { RoleChoice } from '../RoleChoice/RoleChoice.tsx';

const CreateInvite = graphql(`
  mutation CreateInvite($role: Role!, $expiresAt: DateTime!, $note: String!) {
    createInvite(role: $role, expiresAt: $expiresAt, note: $note) {
      link
      invite {
        id
        note
        role
        expiresAt
      }
    }
  }
`);

const EmailInvite = graphql(`
  mutation EmailInvite($token: String!, $email: String!) {
    emailInvite(token: $token, email: $email) {
      id
    }
  }
`);

const CREATE_KEY = ['create-invite'];
const { days: dayLimits, note: noteLimits } = INVITE_LIMITS;

/** Creates an invite, then shows its link. */
export function InviteWindow({ onClose }: { onClose: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>('MEMBER');
  const [days, setDays] = useState(dayLimits.default);
  const [noteError, setNoteError] = useState<string>();
  // Only here, and not in the cache that keeps every answer, so that closing the window forgets the link.
  const [created, setCreated] = useState<CreateInviteMutation['createInvite']>();
  const refreshInvites = () => queryClient.invalidateQueries(invitesQuery(api));
  const create = useMutation({
    mutationKey: CREATE_KEY,
    mutationFn: async (note: string) => {
      const expiresAt = addDays(days).toISOString();
      const { createInvite } = await api.query(CreateInvite, { role, note, expiresAt });
      listInvite(queryClient, createInvite.invite);
      setCreated(createInvite);
    },
    // If only the answer got lost, the invite exists, and someone may want to revoke it.
    onError: refreshInvites,
  });
  const isCreating = () => queryClient.isMutating({ mutationKey: CREATE_KEY }) > 0;

  if (created) {
    const { link, invite } = created;
    return (
      <OneTimeLink
        title="Your invite link is ready"
        description={`Send it to one person. It creates one ${ROLE_NAMES[invite.role].toLowerCase()} account, and works until ${formatDay(new Date(invite.expiresAt))}.`}
        label="Invite link"
        link={link}
        email={{
          help: 'Sends the link above to one address.',
          send: (token, email) => api.query(EmailInvite, { token, email }),
          onFailed: () => void refreshInvites(),
        }}
        onClose={onClose}
      />
    );
  }

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isCreating()) return;
    const field = event.currentTarget.elements.namedItem('note') as HTMLInputElement;
    const note = inviteNote.safeParse(field.value);
    create.reset();
    // Shows the error first, so that a screen reader finds it when it gets to the field.
    flushSync(() => {
      setNoteError(note.success ? undefined : `Use up to ${noteLimits.max.toString()} characters, on one line`);
    });
    if (note.success) create.mutate(note.data);
    else field.focus();
  };

  return (
    <SmallWindow
      title="Invite someone"
      description="You’ll get a link to send them yourself."
      staysOpen={create.isPending}
      onClose={onClose}
    >
      <form noValidate className="mt-5 grid grid-cols-1 gap-5" onSubmit={submit}>
        <div className={`grid grid-cols-1 gap-5 ${create.isPending ? 'opacity-50' : ''}`}>
          <RoleChoice role={role} onChange={setRole} />
          <ExpiryField days={days} onChange={setDays} />
          <TextField
            label="Note (optional)"
            name="note"
            autoComplete="off"
            help="Only admins see it, to tell open invites apart."
            error={noteError}
          />
        </div>
        {create.error && <Notice kind="error" message={create.error.message} />}
        <div className="mt-2 flex justify-end gap-2">
          <Button
            look="secondary"
            isBusy={create.isPending}
            onClick={() => {
              if (!isCreating()) onClose();
            }}
          >
            Cancel
          </Button>
          <Button type="submit" look="main" isBusy={create.isPending}>
            {create.isPending ? 'Creating link…' : 'Create link'}
          </Button>
        </div>
      </form>
    </SmallWindow>
  );
}
