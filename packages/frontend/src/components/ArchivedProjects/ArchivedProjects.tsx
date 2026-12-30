import { Link } from '@tanstack/react-router';
import { useRestore } from '../../utils/archiving.ts';
import type { Project } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';
import { Button } from '../Button/Button.tsx';
import { ProjectIcon } from '../ProjectIcon/ProjectIcon.tsx';

interface ArchivedProjectsProps {
  projects: Project[];
  /** Called when someone follows a link to one of them. */
  onLeave?: (() => void) | undefined;
}

/** Leads to archived projects. Admins can also restore them. */
export function ArchivedProjects({ projects, onLeave }: ArchivedProjectsProps) {
  return (
    <ul aria-label="Archived projects">
      {projects.map((project) => (
        <ArchivedProject key={project.id} project={project} onLeave={onLeave} />
      ))}
    </ul>
  );
}

interface ArchivedProjectProps extends Pick<ArchivedProjectsProps, 'onLeave'> {
  project: Project;
}

function ArchivedProject({ project, onLeave }: ArchivedProjectProps) {
  const isAdmin = useAccount().role === 'admin';
  const { isPending, error, start } = useRestore(project);
  const label = isPending ? 'Restoring…' : 'Restore';
  return (
    <li>
      <div className="flex items-center rounded-[18px] pr-1.25 hover:bg-menu-highlight">
        <Link
          to="/projects/$prefix"
          params={{ prefix: project.prefix }}
          onClick={onLeave}
          className="flex h-11.5 min-w-0 flex-1 items-center gap-3 rounded-[18px] px-3.5 outline-primary focus-visible:outline-2"
        >
          <ProjectIcon color={project.color} size={26} />
          <span className="truncate">{project.name}</span>
        </Link>
        {isAdmin && (
          <Button look="secondary" aria-label={`${label} ${project.name}`} isBusy={isPending} onClick={start}>
            {label}
          </Button>
        )}
      </div>
      {/* Always there, so that screen readers notice when it gets a text. */}
      <p role="alert" className="px-3.5 text-[13px] text-danger">
        {error && <span className="block pt-0.5 pb-2">{error.message}</span>}
      </p>
    </li>
  );
}
