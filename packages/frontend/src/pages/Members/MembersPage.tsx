import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { Button } from '../../components/Button/Button.tsx';
import { InviteList } from '../../components/Members/InviteList/InviteList.tsx';
import { InviteWindow } from '../../components/Members/InviteWindow/InviteWindow.tsx';
import { PeopleList } from '../../components/Members/PeopleList/PeopleList.tsx';
import { useApi } from '../../utils/api.ts';
import { canEmailLinksQuery } from '../../utils/can-email-links.ts';
import { useAccount } from '../../utils/session.ts';

/** Who has an account. Admins also see the open invites, and can invite people. */
export function MembersPage() {
  const account = useAccount();
  const { invite: isInviting = false } = useSearch({ from: '/app/members' });
  const navigate = useNavigate();
  const inviteButtonRef = useRef<HTMLButtonElement>(null);
  const isAdmin = account.role === 'admin';
  // Already here, so that the window with a link doesn't grow after it opens.
  useQuery({ ...canEmailLinksQuery(useApi()), enabled: isAdmin });
  const showInviteWindow = (isShown: boolean) =>
    navigate({ to: '/members', search: isShown ? { invite: true } : {}, replace: true });

  useEffect(() => {
    if (!isInviting) return;
    const button = inviteButtonRef.current;
    // The browser only gives the focus back if the button had it, not when the page opened this way.
    return () => button?.focus();
  }, [isInviting]);

  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <div className="flex h-9 items-center justify-between">
        <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Members</h1>
        {isAdmin && (
          <Button ref={inviteButtonRef} look="main" onClick={() => void showInviteWindow(true)}>
            Invite people
          </Button>
        )}
      </div>
      <PeopleList you={account} />
      {isAdmin && <InviteList />}
      {isAdmin && isInviting && <InviteWindow onClose={() => void showInviteWindow(false)} />}
    </div>
  );
}
