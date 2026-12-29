import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { Button } from '../../components/Button/Button.tsx';
import { NoProjects } from '../../components/Home/NoProjects/NoProjects.tsx';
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
  const isEmpty = projects.data?.length === 0;
  const create = () => {
    setIsCreating(true);
  };
  return (
    <>
      {isEmpty ? (
        <div className="flex justify-center pt-9 pb-16">
          <NoProjects isAdmin={isAdmin} onCreate={create} />
        </div>
      ) : (
        <div className="mx-auto max-w-180 pt-9 pb-16">
          <div className="mb-6 flex h-9 items-center justify-between">
            <h1 className="text-[28px]/[34px] font-medium tracking-[-0.02em]">Projects</h1>
            {isAdmin && (
              <Button look="main" onClick={create}>
                New project
              </Button>
            )}
          </div>
          <LoadStatus query={projects} loading="Loading projects…" />
          <ul>
            {projects.data?.map(({ id, name, color, prefix, openIssueCount }) => (
              <li key={id}>
                <Link
                  to="/projects/$prefix"
                  params={{ prefix }}
                  className="flex h-11.5 items-center gap-3 rounded-[18px] px-3.5 outline-primary hover:bg-menu-highlight focus-visible:outline-2"
                >
                  <ProjectIcon color={color} size={26} />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  <span className="text-[13px] text-muted">{openIssueCount} open</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* Outside of both, so that it stays as it is when someone else creates the first project. */}
      {isCreating && (
        <NewProjectWindow
          title={isEmpty ? 'Create your first project' : undefined}
          onClose={() => {
            setIsCreating(false);
          }}
        />
      )}
    </>
  );
}
