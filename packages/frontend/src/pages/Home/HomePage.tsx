import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { ArchivedProjects } from '../../components/ArchivedProjects/ArchivedProjects.tsx';
import { Button } from '../../components/Button/Button.tsx';
import { NoProjects } from '../../components/Home/NoProjects/NoProjects.tsx';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { NewProjectWindow } from '../../components/NewProjectWindow/NewProjectWindow.tsx';
import { ProjectIcon } from '../../components/ProjectIcon/ProjectIcon.tsx';
import { useApi } from '../../utils/api.ts';
import { projectsQuery, splitProjects } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';

/** Leads to every project, until there is a dashboard. */
export function HomePage() {
  const projects = useQuery(projectsQuery(useApi()));
  const isAdmin = useAccount().role === 'admin';
  const isEmpty = projects.data?.length === 0;
  const { active, archived } = splitProjects(projects.data);
  const isAllArchived = active.length === 0 && archived.length > 0;
  const headingRef = useRef<HTMLHeadingElement>(null);
  /** Of the window for a new project, while it's open. Kept when the list changes behind it. */
  const [windowTitle, setWindowTitle] = useState<string>();
  /** Whichever button opens that window now. */
  const [createButton, setCreateButton] = useState<HTMLButtonElement | null>(null);
  const isCreating = windowTitle !== undefined;
  const create = () => {
    setWindowTitle(isEmpty ? 'Create your first project' : 'New project');
  };

  useEffect(() => {
    if (!isCreating) return;
    // The browser can't give the focus back if the button that had it made way for the other one.
    return () => createButton?.focus();
  }, [isCreating, createButton]);

  useEffect(() => {
    if (!isAllArchived) return;
    const heading = headingRef.current;
    return () => {
      // Whoever restored a project had the focus on its button, which is gone.
      if (document.activeElement === document.body) heading?.focus();
    };
  }, [isAllArchived]);

  return (
    <>
      {isEmpty ? (
        <div className="flex justify-center pt-9 pb-16">
          <NoProjects isAdmin={isAdmin} createButtonRef={setCreateButton} onCreate={create} />
        </div>
      ) : (
        <div className="mx-auto max-w-180 pt-9 pb-16">
          <div className="mb-6 flex h-9 items-center justify-between">
            <h1 ref={headingRef} tabIndex={-1} className="text-[28px]/[34px] font-medium tracking-[-0.02em] outline-none">
              Projects
            </h1>
            {isAdmin && (
              <Button ref={setCreateButton} look="main" onClick={create}>
                New project
              </Button>
            )}
          </div>
          <LoadStatus query={projects} loading="Loading projects…" />
          {active.length > 0 && (
            <ul>
              {active.map(({ id, name, color, prefix, openIssueCount }) => (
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
          )}
          {isAllArchived && (
            <>
              <h2 className="mb-1.5 px-3.5 text-muted">Archived projects</h2>
              <ArchivedProjects projects={archived} />
            </>
          )}
        </div>
      )}
      {/* Outside of both, so that it stays as it is when someone else creates the first project. */}
      {isCreating && (
        <NewProjectWindow
          title={windowTitle}
          onClose={() => {
            setWindowTitle(undefined);
          }}
        />
      )}
    </>
  );
}
