import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useApi } from '../../utils/api.ts';
import { tellOtherTabs } from '../../utils/other-tabs.ts';
import { SIGN_OUT_KEY, type Account } from '../../utils/session.ts';
import { Icon } from '../Icon/Icon.tsx';

interface AvatarMenuProps {
  /** Whoever is signed in. */
  account: Account;
  /** Runs once the server has signed them out. */
  onSignOut: () => void;
}

/** The initials of whoever is signed in, which open a menu to sign out. */
export function AvatarMenu({ account, onSignOut }: AvatarMenuProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const signOut = useMutation({
    mutationKey: SIGN_OUT_KEY,
    mutationFn: () => api.post('/auth/sign-out'),
    onSuccess: () => {
      tellOtherTabs(null);
      onSignOut();
    },
  });
  const initials = findInitials(account.name);
  return (
    // Radix keeps the page still behind a modal menu with a style that the server's security policy blocks.
    <DropdownMenu.Root
      modal={false}
      onOpenChange={(isOpen) => {
        if (!isOpen && signOut.isError) signOut.reset();
      }}
    >
      <DropdownMenu.Trigger
        aria-label={`${initials}, account menu for ${account.name}`}
        className="peer grid size-9 place-items-center rounded-full bg-avatar text-[9.5px] font-bold text-on-avatar outline-primary focus-visible:outline-2 data-[state=open]:outline-2"
      >
        {initials}
      </DropdownMenu.Trigger>
      {/* Dims everything below the top bar. */}
      <div className="fixed inset-x-0 top-15 bottom-0 z-10 hidden bg-page/55 peer-data-[state=open]:block" />
      <DropdownMenu.Content
        align="end"
        sideOffset={10}
        className="z-10 w-75 rounded-[28px] border border-menu-line bg-menu p-2.5 shadow-menu outline-none"
      >
        <DropdownMenu.Label className="grid grid-cols-1 gap-px px-3.5 pt-2.5 pb-1.5">
          <span className="truncate font-semibold">{account.name}</span>
          <span className="truncate text-xs text-muted">{account.email}</span>
        </DropdownMenu.Label>
        <DropdownMenu.Separator className="mx-3.5 my-2.5 h-px bg-line" />
        <DropdownMenu.Item
          className="grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-3.25 rounded-[18px] px-3.75 py-3.25 outline-none data-highlighted:bg-menu-highlight"
          onSelect={(event) => {
            // Keeps the menu open, so that it can say why it failed.
            event.preventDefault();
            if (queryClient.isMutating({ mutationKey: SIGN_OUT_KEY }) === 0) signOut.mutate();
          }}
        >
          <Icon name="sign-out" />
          {signOut.isPending ? 'Signing out…' : 'Sign out'}
          {/* Inside the item, because a menu can only hold items. */}
          {signOut.error && (
            <span role="alert" className="col-start-2 text-xs text-danger">
              {signOut.error.message}
            </span>
          )}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

/** The first letter of the name, and of its last word if there are more. */
function findInitials(name: string): string {
  return (name.match(/^\S|(?<=\s)\S(?=\S*$)/gu) ?? []).join('').toUpperCase();
}
