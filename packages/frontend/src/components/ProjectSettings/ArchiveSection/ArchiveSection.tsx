import { useState } from 'react';
import { useArchive } from '../../../utils/archiving.ts';
import type { Project } from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';

/** Archives a project, after a confirmation. The page then shows that it's archived, without this section. */
export function ArchiveSection({ project }: { project: Project }) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <section className="mt-8 flex items-center justify-between gap-6 rounded-[28px] border border-line bg-card px-7 py-6 max-sm:px-5">
      <div>
        <h2 className="font-semibold">Archive project</h2>
        <p className="mt-1 text-xs/[18px] text-muted">
          Hides the project from the project menu. Its issues are kept, and an admin can restore it.
        </p>
      </div>
      <div className="shrink-0">
        <Button
          look="secondary"
          onClick={() => {
            setIsAsking(true);
          }}
        >
          Archive project
        </Button>
      </div>
      {isAsking && (
        <ArchiveWindow
          project={project}
          onClose={() => {
            setIsAsking(false);
          }}
        />
      )}
    </section>
  );
}

function ArchiveWindow({ project, onClose }: { project: Project; onClose: () => void }) {
  const archive = useArchive(project);
  return (
    <SmallWindow
      title={`Archive ${project.name}?`}
      description="The project leaves the project menu for everyone. Nothing is deleted, and its issues are kept. An admin can restore it from “Archived projects” in the project menu."
      staysOpen={archive.isPending}
      onClose={onClose}
    >
      {archive.error && (
        <div className="mt-5">
          <Notice kind="error" message={archive.error.message} />
        </div>
      )}
      <div className="mt-7 flex justify-end gap-2">
        <Button
          look="secondary"
          isBusy={archive.isPending}
          onClick={() => {
            if (!archive.isRunning()) onClose();
          }}
        >
          Cancel
        </Button>
        <Button look="main" isBusy={archive.isPending} onClick={archive.start}>
          {archive.isPending ? 'Archiving…' : 'Archive project'}
        </Button>
      </div>
    </SmallWindow>
  );
}
