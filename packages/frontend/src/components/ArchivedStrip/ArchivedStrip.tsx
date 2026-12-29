import type { Ref } from 'react';
import { useRestore } from '../../utils/archiving.ts';
import type { Project } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';
import { Button } from '../Button/Button.tsx';
import { Strip } from '../Strip/Strip.tsx';

interface ArchivedStripProps {
  project: Project;
  /** For moving the focus to the message, when what had it is gone. */
  messageRef: Ref<HTMLParagraphElement>;
}

/** Says that nobody can change the project of this page. Admins can restore it. */
export function ArchivedStrip({ project, messageRef }: ArchivedStripProps) {
  const isAdmin = useAccount().role === 'admin';
  const restore = useRestore(project);
  return (
    <Strip kind="locked">
      <p ref={messageRef} tabIndex={-1} className="flex-1 py-2 pr-3 text-muted outline-none">
        <strong className="mr-1.5 font-semibold text-primary">This project is archived.</strong> You can read its
        issues, but not change them.
      </p>
      {isAdmin && (
        <>
          <p role="alert" className="py-2 text-right text-danger">
            {restore.error?.message}
          </p>
          <div className="shrink-0">
            <Button look="secondary" isBusy={restore.isPending} onClick={restore.start}>
              {restore.isPending ? 'Restoring…' : 'Restore'}
            </Button>
          </div>
        </>
      )}
    </Strip>
  );
}
