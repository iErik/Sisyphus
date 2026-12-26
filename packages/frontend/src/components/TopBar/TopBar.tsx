import { Link } from '@tanstack/react-router';
import type { Account } from '../../utils/session.ts';
import { AvatarMenu } from '../AvatarMenu/AvatarMenu.tsx';

interface TopBarProps {
  account: Account;
  onSignOut: () => void;
}

export function TopBar({ account, onSignOut }: TopBarProps) {
  return (
    <header className="flex h-14 items-center justify-between px-6 pt-4">
      <Link to="/" className="font-semibold">
        Sisyphus
      </Link>
      <AvatarMenu account={account} onSignOut={onSignOut} />
    </header>
  );
}
