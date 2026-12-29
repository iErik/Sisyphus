import { Outlet, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { RequestError } from '../../utils/api.ts';
import { useProject } from '../../utils/projects.ts';
import { ArchivedStrip } from '../ArchivedStrip/ArchivedStrip.tsx';

/** What every page of a project has in common: it says so if the project is archived. */
export function ProjectLayout() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const { data, error } = useProject(prefix);
  // What it was before says nothing about an address that leads nowhere now.
  const project = error instanceof RequestError && error.code === 'NOT_FOUND' ? undefined : data;
  const pageRef = useRef<HTMLDivElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const lastRef = useRef(project);
  useEffect(() => {
    const last = lastRef.current;
    lastRef.current = project;
    const hasChanged = last && last.id === project?.id && !last.archivedAt !== !project.archivedAt;
    // The button that did it is gone, and the focus with it.
    if (!hasChanged || document.activeElement !== document.body) return;
    const target = project.archivedAt ? messageRef.current : pageRef.current?.querySelector('h1');
    target?.focus();
  }, [project]);
  return (
    // At least as high as the window, without the top bar and the space around it.
    <div ref={pageRef} className="flex min-h-[calc(100dvh-5.25rem)] flex-col">
      {project?.archivedAt && (
        <div className="mb-3">
          <ArchivedStrip key={project.id} project={project} messageRef={messageRef} />
        </div>
      )}
      <Outlet />
    </div>
  );
}
