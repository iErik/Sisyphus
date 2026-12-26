import { Link } from '@tanstack/react-router';

export function TopBar() {
  return (
    <header className="flex h-14 items-center px-6 pt-4">
      <Link to="/" className="font-semibold">
        Sisyphus
      </Link>
    </header>
  );
}
