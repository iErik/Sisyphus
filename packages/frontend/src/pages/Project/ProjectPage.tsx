import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { Board } from '../../components/Project/Board/Board.tsx';
import { BoardPlaceholder } from '../../components/Project/BoardPlaceholder/BoardPlaceholder.tsx';
import { ConnectionStrip } from '../../components/Project/ConnectionStrip/ConnectionStrip.tsx';
import { IssueList } from '../../components/Project/IssueList/IssueList.tsx';
import { ListPlaceholder } from '../../components/Project/ListPlaceholder/ListPlaceholder.tsx';
import { ViewSwitch } from '../../components/Project/ViewSwitch/ViewSwitch.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { useConnection } from '../../utils/connection.ts';
import { issuesQuery } from '../../utils/issues.ts';
import { useProjectView } from '../../utils/project-view.ts';
import { useProject } from '../../utils/projects.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** The issues of one project, on a board or in a list. */
export function ProjectPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const project = useProject(prefix);
  const issues = useQuery(issuesQuery(useApi(), prefix));
  const { view, choose } = useProjectView(prefix);
  const { isLost, isTrying, tryAgain } = useConnection([project, issues]);
  // Only the project's own answer says that it doesn't exist.
  if (project.error instanceof RequestError && project.error.code === 'NOT_FOUND') return <NotFoundPage />;
  // The page needs both. Either one can fail alone, and trying again asks for whatever is missing.
  const page = {
    data: project.data && issues.data,
    error: project.error ?? issues.error,
    isFetching: isTrying,
    refetch: () => Promise.all([project, issues].filter(({ data }) => !data).map((query) => query.refetch())),
  };
  const isLoading = !page.data && !isLost && page.isFetching;
  // The page's main heading, unless the project's name already is.
  const NotLoadedHeading = project.data ? 'h2' : 'h1';
  return (
    // At least as high as the window, without the top bar and the space around it.
    <div className="flex min-h-[calc(100dvh-5.25rem)] flex-col gap-3">
      {project.data && <h1 className="sr-only">{project.data.name}</h1>}
      {isLost ? (
        <ConnectionStrip isTrying={isTrying} onTry={tryAgain} />
      ) : (
        <LoadStatus query={page} loading="Loading the issues…" isLoadingHidden />
      )}
      {/* Without issues or their shapes, there's nothing to switch. */}
      {project.data && (page.data ?? isLoading) && <ViewSwitch view={view} onChoose={choose} />}
      {!page.data && isLost && (
        <div className="grid flex-1 place-content-center text-center">
          <NotLoadedHeading className="text-base font-semibold">This page isn’t loaded yet</NotLoadedHeading>
          <p className="mt-1.5 text-muted">It appears here as soon as the server can be reached.</p>
        </div>
      )}
      {isLoading && (view === 'board' ? <BoardPlaceholder /> : <ListPlaceholder />)}
      {page.data && view === 'board' && <Board key={page.data.id} statuses={page.data.statuses} prefix={prefix} />}
      {/* Another project starts over with its own collapsed groups. */}
      {page.data && view === 'list' && <IssueList key={page.data.id} project={page.data} prefix={prefix} />}
    </div>
  );
}
