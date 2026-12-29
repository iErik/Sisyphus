import { Link, useParams } from '@tanstack/react-router';
import { useProject } from '../../utils/projects.ts';
import type { Account } from '../../utils/session.ts';
import { AvatarMenu } from '../AvatarMenu/AvatarMenu.tsx';
import { ProjectMenu } from '../ProjectMenu/ProjectMenu.tsx';

interface TopBarProps {
  account: Account;
  onSignOut: () => void;
}

/** Inside a project, it shows that project's menu. */
export function TopBar({ account, onSignOut }: TopBarProps) {
  const { prefix } = useParams({ strict: false });
  return (
    <header className="flex h-14 items-center justify-between gap-4 px-6 pt-4">
      {prefix ? <OpenProject prefix={prefix} /> : <HomeLink />}
      <AvatarMenu account={account} onSignOut={onSignOut} />
    </header>
  );
}

function OpenProject({ prefix }: { prefix: string }) {
  const { data: project } = useProject(prefix);
  return project ? <ProjectMenu project={project} /> : <HomeLink />;
}

function HomeLink() {
  return (
    <Link to="/" className="font-semibold">
      Sisyphus
    </Link>
  );
}
