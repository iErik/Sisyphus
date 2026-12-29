import { useParams } from '@tanstack/react-router';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { RequestError } from '../../utils/api.ts';
import { useProject } from '../../utils/projects.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** One project. Its issues come later. */
export function ProjectPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const project = useProject(prefix);
  if (project.error instanceof RequestError && project.error.code === 'NOT_FOUND') return <NotFoundPage />;
  return (
    <>
      {project.data && <h1 className="font-semibold wrap-anywhere">{project.data.name}</h1>}
      <LoadStatus query={project} loading="Loading the project…" loaded="No issues yet" />
    </>
  );
}
