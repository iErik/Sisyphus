import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { ProjectIcon } from '../../components/ProjectIcon/ProjectIcon.tsx';
import { useApi } from '../../utils/api.ts';
import { projectsQuery } from '../../utils/projects.ts';

/** Leads to every project, until there is a dashboard. */
export function HomePage() {
  const projects = useQuery(projectsQuery(useApi()));
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <h1 className="mb-6 text-[28px]/[34px] font-medium tracking-[-0.02em]">Projects</h1>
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
    </div>
  );
}
