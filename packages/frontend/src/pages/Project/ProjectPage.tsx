import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { IssueList } from '../../components/IssueList/IssueList.tsx';
import { ListPlaceholder } from '../../components/IssueList/ListPlaceholder/ListPlaceholder.tsx';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { issuesQuery } from '../../utils/issues.ts';
import { useProject } from '../../utils/projects.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** The issues of one project. */
export function ProjectPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const project = useProject(prefix);
  const issues = useQuery(issuesQuery(useApi(), prefix));
  const isMissing = [project.error, issues.error].some(
    (error) => error instanceof RequestError && error.code === 'NOT_FOUND',
  );
  if (isMissing) return <NotFoundPage />;
  // Either one can fail alone, and trying again asks for whatever is missing.
  const both = {
    data: project.data && issues.data,
    error: project.error ?? issues.error,
    isFetching: project.isFetching || issues.isFetching,
    refetch: () => Promise.all([project, issues].filter(({ data }) => !data).map((query) => query.refetch())),
  };
  return (
    // At least as high as the window, without the top bar and the space around it.
    <div className="flex min-h-[calc(100dvh-5.25rem)] flex-col gap-3">
      {project.data && <h1 className="sr-only">{project.data.name}</h1>}
      <div className={both.error && !both.data && !both.isFetching ? undefined : 'sr-only'}>
        <LoadStatus query={both} loading="Loading the issues…" />
      </div>
      {both.isFetching && !both.data && <ListPlaceholder />}
      {/* Another project starts over with its own collapsed groups. */}
      {both.data && issues.data && <IssueList key={issues.data.id} project={issues.data} prefix={prefix} />}
    </div>
  );
}
