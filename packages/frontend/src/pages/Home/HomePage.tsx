import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../components/Button/Button.tsx';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { NewProjectWindow } from '../../components/NewProjectWindow/NewProjectWindow.tsx';
import { ProjectIcon } from '../../components/ProjectIcon/ProjectIcon.tsx';
import { useApi } from '../../utils/api.ts';
import { projectsQuery } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';

/** Leads to every project, until there is a dashboard. */
export function HomePage() {
  const projects = useQuery(projectsQuery(useApi()));
  const isAdmin = useAccount().role === 'admin';
  const [isCreating, setIsCreating] = useState(false);
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <div className="mb-6 flex h-9 items-center justify-between">
        <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Projects</h1>
        {isAdmin && (
          <Button
            look="main"
            onClick={() => {
              setIsCreating(true);
            }}
          >
            New project
          </Button>
        )}
      </div>
      <LoadStatus
        query={projects}
        loading="Loading projects…"
        loaded={projects.data?.length === 0 ? 'There are no projects yet' : undefined}
      />
      <ul>
        {projects.data?.map(({ id, name, color, prefix }) => (
          <li key={id}>
            <Link
              to="/projects/$prefix"
              params={{ prefix }}
              className="flex h-11.5 items-center gap-3 rounded-[18px] px-3.5 outline-primary hover:bg-menu-highlight focus-visible:outline-2"
            >
              <ProjectIcon color={color} size={26} />
              <span className="truncate">{name}</span>
            </Link>
          </li>
        ))}
      </ul>
      {isCreating && (
        <NewProjectWindow
          onClose={() => {
            setIsCreating(false);
          }}
        />
      )}
    </div>
  );
}
