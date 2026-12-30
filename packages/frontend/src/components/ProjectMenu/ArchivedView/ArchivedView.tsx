import { useEffect, useRef } from 'react';
import type { Project } from '../../../utils/projects.ts';
import { ArchivedProjects } from '../../ArchivedProjects/ArchivedProjects.tsx';
import { Icon } from '../../Icon/Icon.tsx';

interface ArchivedViewProps {
  projects: Project[];
  onBack: () => void;
  onLeave: () => void;
}

/** The archived projects, in place of the rest of the project menu. */
export function ArchivedView({ projects, onBack, onLeave }: ArchivedViewProps) {
  const backRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Also when a project that's gone took the focus with it, even if another took its place.
    if (document.activeElement === document.body) backRef.current?.focus();
  }, [projects]);
  return (
    <>
      <button
        ref={backRef}
        type="button"
        aria-label="Archived projects, back to the project menu"
        onClick={onBack}
        className="mb-0.5 flex h-11.5 w-full items-center gap-3 rounded-[18px] px-3.5 outline-primary hover:bg-menu-highlight focus-visible:outline-2"
      >
        <Icon name="back" />
        Archived projects
      </button>
      <ArchivedProjects projects={projects} onLeave={onLeave} />
    </>
  );
}
