import { useMutation, useQueryClient } from '@tanstack/react-query';
import { findDeadLinkReason } from '../../../utils/links.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';

const REVOKE_KEY = ['revoke-link'];

interface RevokeWindowProps {
  title: string;
  description: string;
  buttonLabel: string;
  /** Revokes the link on the server. */
  onRevoke: () => Promise<unknown>;
  /** Runs once the link doesn't work anymore, whether or not that's because of this window. */
  onDead: () => void;
  /** Runs when someone cancels, and once the link is revoked. */
  onClose: () => void;
}

/** Asks for confirmation, then makes a link stop working. */
export function RevokeWindow({
  title,
  description,
  buttonLabel,
  onRevoke,
  onDead,
  onClose,
}: RevokeWindowProps) {
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationKey: REVOKE_KEY,
    mutationFn: onRevoke,
    onSettled: (_, error) => {
      // Even when this window still has to say why, so that the page can already show it, and the
      // focus never returns to a button that is about to go.
      if (!error || findDeadLinkReason(error)) onDead();
    },
  });
  const isRevoking = () => queryClient.isMutating({ mutationKey: REVOKE_KEY }) > 0;

  return (
    <SmallWindow title={title} description={description} staysOpen={revoke.isPending} onClose={onClose}>
      {revoke.error && (
        <div className="mt-5">
          <Notice kind="error" message={revoke.error.message} />
        </div>
      )}
      <div className="mt-7 flex justify-end gap-2">
        <Button
          look="secondary"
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
          {revoke.isPending ? 'Revoking…' : buttonLabel}
        </Button>
      </div>
    </SmallWindow>
  );
}
