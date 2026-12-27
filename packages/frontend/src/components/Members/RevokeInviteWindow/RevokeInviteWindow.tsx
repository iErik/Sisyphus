import { useMutation, useQueryClient } from '@tanstack/react-query';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { formatDaysFromNow } from '../../../utils/dates.ts';
import { invitesQuery, type Invite } from '../../../utils/invites.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';

const RevokeInvite = graphql(`
  mutation RevokeInvite($id: ID!) {
    revokeInvite(id: $id) {
      id
    }
  }
`);

const REVOKE_KEY = ['revoke-invite'];

interface RevokeInviteWindowProps {
  invite: Invite;
  /** Runs when someone cancels, and once the invite is revoked. */
  onClose: () => void;
}

/** Asks for confirmation, then makes the link of an invite stop working. */
export function RevokeInviteWindow({ invite, onClose }: RevokeInviteWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const { queryKey } = invitesQuery(api);
  const revoke = useMutation({
    mutationKey: REVOKE_KEY,
    mutationFn: async () => {
      try {
        await api.query(RevokeInvite, { id: invite.id });
      } catch (error) {
        // Another admin was first, or the answer to an earlier try got lost.
        if (!(error instanceof RequestError) || error.code !== 'INVITE_REVOKED') throw error;
      }
    },
    onSuccess: () => {
      queryClient.setQueryData(
        queryKey,
        (old) => old && { invites: old.invites.filter(({ id }) => id !== invite.id) },
      );
    },
    onSettled: () => {
      // Also after a failure, because someone can have used the invite in the meantime.
      void queryClient.invalidateQueries({ queryKey });
    },
  });
  const isRevoking = () => queryClient.isMutating({ mutationKey: REVOKE_KEY }) > 0;

  return (
    <SmallWindow
      title="Revoke this invite?"
      description={`${describeLink(invite)} stops working right away. If they still need an account, create a new invite.`}
      isBusy={revoke.isPending}
      onClose={onClose}
    >
      {revoke.error && (
        <div className="mt-5">
          <Notice kind="error" message={revoke.error.message} />
        </div>
      )}
      <div className="mt-7 flex justify-end gap-2">
        <Button
          look="second"
          isBusy={revoke.isPending}
          onClick={() => {
            if (!isRevoking()) onClose();
          }}
        >
          Cancel
        </Button>
        <Button
          look="danger"
          isBusy={revoke.isPending}
          onClick={() => {
            // Here rather than above, so that it only runs while this window is open.
            if (!isRevoking()) revoke.mutate(undefined, { onSuccess: onClose });
          }}
        >
          {revoke.isPending ? 'Revoking…' : 'Revoke invite'}
        </Button>
      </div>
    </SmallWindow>
  );
}

function describeLink({ note, role, expiresAt }: Invite): string {
  if (note) return `The link for “${note}”`;
  return `The ${ROLE_NAMES[role].toLowerCase()} link that expires ${formatDaysFromNow(new Date(expiresAt))}`;
}
