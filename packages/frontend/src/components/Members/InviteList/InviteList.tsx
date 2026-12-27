import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useApi } from '../../../utils/api.ts';
import { formatDaysFromNow } from '../../../utils/dates.ts';
import { invitesQuery, type Invite } from '../../../utils/invites.ts';
import { ROLE_NAMES } from '../../../utils/role-names.ts';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { MembersSection } from '../MembersSection/MembersSection.tsx';
import { RevokeInviteWindow } from '../RevokeInviteWindow/RevokeInviteWindow.tsx';

/** The invites that still work. Only for admins. */
export function InviteList() {
  const query = invitesQuery(useApi());
  const queryClient = useQueryClient();
  const invites = useQuery(query);
  const [revoking, setRevoking] = useState<Invite>();
  const titleRef = useRef<HTMLHeadingElement>(null);

  const closeWindow = () => {
    // Right away, because nothing on the page can have the focus before. The browser gives it back to
    // the button that opened the window, unless that button is gone or about to go.
    flushSync(() => {
      setRevoking(undefined);
    });
    const open = queryClient.getQueryData(query.queryKey)?.invites ?? [];
    if (!open.some(({ id }) => id === revoking?.id)) titleRef.current?.focus();
  };

  return (
    <MembersSection
      title="Open invites"
      description="Each link creates one account, then stops working."
      titleRef={titleRef}
    >
      <LoadStatus query={invites} loading="Loading invites…" />
      {invites.data?.invites.length === 0 && (
        <p className="text-xs text-muted">
          No open invites. They show up here until they’re used, revoked or expired.
        </p>
      )}
      {invites.data && invites.data.invites.length > 0 && (
        <ul className="grid grid-cols-1 gap-5.5">
          {invites.data.invites.map((invite) => (
            <InviteRow
              key={invite.id}
              invite={invite}
              onRevoke={() => {
                setRevoking(invite);
              }}
            />
          ))}
        </ul>
      )}
      {revoking && <RevokeInviteWindow invite={revoking} onClose={closeWindow} />}
    </MembersSection>
  );
}

function InviteRow({ invite, onRevoke }: { invite: Invite; onRevoke: () => void }) {
  const id = useId();
  return (
    <li className="flex min-h-7 items-center gap-4 text-xs text-muted">
      {/* On a phone, the rest goes below the note. Only the note is ever cut off. */}
      <div id={`${id}-invite`} className="min-w-0 flex-1 items-center gap-4 sm:flex">
        <p className={`truncate text-sm sm:flex-1 ${invite.note ? 'text-primary' : ''}`}>
          {invite.note ?? 'No note'}
        </p>
        <div className="flex shrink-0 flex-wrap gap-x-4">
          <p>Expires {formatDaysFromNow(new Date(invite.expiresAt))}</p>
          <p className="sm:w-16 sm:text-right">{ROLE_NAMES[invite.role]}</p>
        </div>
      </div>
      <button
        type="button"
        id={`${id}-revoke`}
        // Says which invite, for people who can't see the row.
        aria-labelledby={`${id}-revoke ${id}-invite`}
        className="-my-0.5 -mr-1.5 h-8 rounded-full px-2.5 text-primary outline-primary focus-visible:outline-2"
        onClick={onRevoke}
      >
        Revoke
      </button>
    </li>
  );
}
