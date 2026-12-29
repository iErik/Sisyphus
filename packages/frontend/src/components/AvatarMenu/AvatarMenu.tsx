import { Link } from '@tanstack/react-router';
import { DropdownMenu } from 'radix-ui';
import { useState } from 'react';
import type { Account } from '../../utils/session.ts';
import { useServerInfo } from '../../utils/server-info.ts';
import { useSignOut } from '../../utils/use-sign-out.ts';
import { Avatar, findInitials } from '../Avatar/Avatar.tsx';
import { Icon } from '../Icon/Icon.tsx';
import { VersionLine } from '../VersionLine/VersionLine.tsx';

interface AvatarMenuProps {
  /** Whoever is signed in. */
  account: Account;
  /** Runs once the server has signed them out. */
  onSignOut: () => void;
}

const ITEM_LOOK =
  'grid cursor-pointer grid-cols-[auto_1fr] items-center gap-x-3.25 rounded-[18px] px-3.75 py-3.25 outline-none data-highlighted:bg-menu-highlight';

const PAGES = [
  { to: '/settings', icon: 'settings', name: 'Settings' },
  { to: '/members', icon: 'members', name: 'Members' },
] as const;

/** The initials of whoever is signed in, which open a menu. */
export function AvatarMenu({ account, onSignOut }: AvatarMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  // Asks before the menu opens, so that its last line is there at once.
  useServerInfo();
  const signOut = useSignOut(onSignOut);
  return (
    // Radix keeps the page still behind a modal menu with a style that the server's security policy blocks.
    <DropdownMenu.Root
      modal={false}
      open={isOpen}
      onOpenChange={(shouldOpen) => {
        // Stays open until the server answers, so that it can say why signing out failed.
        if (signOut.isPending) return;
        setIsOpen(shouldOpen);
        if (!shouldOpen) signOut.reset();
      }}
    >
      <DropdownMenu.Trigger
        aria-label={`${findInitials(account.name)}, account menu for ${account.name}`}
        className="peer/account rounded-full outline-primary focus-visible:outline-2 data-[state=open]:outline-2"
      >
        <Avatar account={account} size={36} />
      </DropdownMenu.Trigger>
      {/* Dims everything below the top bar. */}
      <div className="fixed inset-x-0 top-15 bottom-0 z-10 hidden bg-page/55 peer-data-[state=open]/account:block" />
      <DropdownMenu.Content
        align="end"
        sideOffset={10}
        className="z-10 w-75 rounded-[28px] border border-menu-line bg-menu p-2.5 shadow-menu outline-none"
      >
        <DropdownMenu.Label className="grid grid-cols-1 gap-px px-3.5 pt-2.5 pb-1.5">
          <span className="truncate font-semibold">{account.name}</span>
          <span className="truncate text-xs text-muted">{account.email}</span>
        </DropdownMenu.Label>
        <Divider />
        {/* The link's own `disabled` would replace its role, and menus can't hold plain links. */}
        {PAGES.map(({ to, icon, name }) => (
          <DropdownMenu.Item key={to} asChild disabled={signOut.isPending} className={ITEM_LOOK}>
            <Link
              to={to}
              onClick={(event) => {
                if (signOut.isPending) event.preventDefault();
              }}
            >
              <Icon name={icon} />
              {name}
            </Link>
          </DropdownMenu.Item>
        ))}
        <Divider />
        <DropdownMenu.Item
          className={ITEM_LOOK}
          onSelect={(event) => {
            // Keeps the menu open, so that it can say why it failed.
            event.preventDefault();
            signOut.start();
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
        <VersionItem />
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );
}

/** Stays usable while signing out, because it needs no session and leaves the page as it is. */
function VersionItem() {
  const server = useServerInfo();
  if (!server) return null;
  return (
    <>
      <Divider />
      <DropdownMenu.Item asChild>
        <VersionLine
          server={server}
          className="block rounded-[18px] px-3.75 py-2.5 text-xs wrap-anywhere text-muted outline-none data-highlighted:bg-menu-highlight"
        />
      </DropdownMenu.Item>
    </>
  );
}

function Divider() {
  return <DropdownMenu.Separator className="mx-3.5 my-2.5 h-px bg-line" />;
}
