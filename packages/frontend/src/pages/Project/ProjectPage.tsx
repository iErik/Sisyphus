import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { Board } from '../../components/Project/Board/Board.tsx';
import { BoardPlaceholder } from '../../components/Project/BoardPlaceholder/BoardPlaceholder.tsx';
import { ConnectionStrip } from '../../components/Project/ConnectionStrip/ConnectionStrip.tsx';
import { IssueList } from '../../components/Project/IssueList/IssueList.tsx';
import { IssuePanel } from '../../components/Project/IssuePanel/IssuePanel.tsx';
import { ListPlaceholder } from '../../components/Project/ListPlaceholder/ListPlaceholder.tsx';
import { ViewSwitch } from '../../components/Project/ViewSwitch/ViewSwitch.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { useConnection } from '../../utils/connection.ts';
import { findListed, useIssue } from '../../utils/issue.ts';
import { issuesQuery } from '../../utils/issues.ts';
import { useProjectView } from '../../utils/project-view.ts';
import { useProject } from '../../utils/projects.ts';
import { focusRow } from '../../utils/row-keys.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** The issues of one project, on a board or in a list, and the open one in a panel next to them. */
export function ProjectPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const { id } = useParams({ strict: false });
  const navigate = useNavigate();
  const project = useProject(prefix);
  const issues = useQuery(issuesQuery(useApi(), prefix));
  const issue = useIssue(prefix, id);
  const { view, choose } = useProjectView(prefix);
  const { isLost, isTrying, tryAgain } = useConnection([project, issues, ...(id === undefined ? [] : [issue])]);
  useFocusAfterClosing(prefix, id);
  // Only the project's own answer says that it doesn't exist.
  if (project.error instanceof RequestError && project.error.code === 'NOT_FOUND') return <NotFoundPage />;
  // The page needs both. Either one can fail alone, and trying again asks for whatever is missing.
  const page = {
    data: project.data && issues.data,
    error: project.error ?? issues.error,
    isFetching: project.isFetching || issues.isFetching,
    refetch: () => Promise.all([project, issues].filter(({ data }) => !data).map((query) => query.refetch())),
  };
  const isLoading = !page.data && !isLost && page.isFetching;
  // The page's main heading, unless the project's name already is.
  const NotLoadedHeading = project.data ? 'h2' : 'h1';
  return (
    <div className="flex flex-1 flex-col gap-3">
      {project.data && <h1 tabIndex={-1} className="sr-only">{project.data.name}</h1>}
      {isLost ? (
        <ConnectionStrip isTrying={isTrying} onTry={tryAgain} />
      ) : (
        <LoadStatus query={page} loading="Loading the issues…" isLoadingHidden />
      )}
      {/* Without issues or their shapes, there's nothing to switch. */}
      {project.data && (page.data ?? isLoading) && <ViewSwitch view={view} onChoose={choose} />}
      {/* The board reaches further to the right, so it ends where the panel starts. */}
      <div className={`flex flex-1 ${view === 'board' ? 'gap-6' : 'gap-4'}`}>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {!page.data && isLost && (
            <div className="grid flex-1 place-content-center text-center">
              <NotLoadedHeading className="text-base font-semibold">This page isn’t loaded yet</NotLoadedHeading>
              <p className="mt-1.5 text-muted">It appears here as soon as the server can be reached.</p>
            </div>
          )}
          {isLoading && (view === 'board' ? <BoardPlaceholder /> : <ListPlaceholder />)}
          {page.data && view === 'board' && (
            <Board key={page.data.id} statuses={page.data.statuses} prefix={prefix} openId={id} />
          )}
          {/* Another project starts over with its own collapsed groups. */}
          {page.data && view === 'list' && <IssueList key={page.data.id} project={page.data} prefix={prefix} openId={id} />}
        </div>
        {id !== undefined && (
          <div className="relative min-h-80 w-[min(30rem,10rem+25vw)] shrink-0">
            {/* As high as the view, so that a long description never makes the page longer. */}
            <div className="absolute inset-0">
              <IssuePanel
                key={id}
                id={id}
                issue={issue.data ?? findListed(issues.data?.statuses ?? [], id)}
                query={issue}
                isLost={isLost}
                viewName={view}
                onClose={() => void navigate({ to: '/projects/$prefix', params: { prefix }, resetScroll: false })}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Gives the focus back to the row of an issue once it's closed, however someone did that. */
function useFocusAfterClosing(prefix: string, id: string | undefined) {
  const lastRef = useRef({ prefix, id });
  useEffect(() => {
    const last = lastRef.current;
    lastRef.current = { prefix, id };
    if (id !== undefined || last.id === undefined || last.prefix !== prefix) return;
    const row = document.getElementById(last.id);
    // An address can also have the ID of something else on the page, such as `root`.
    if (row?.matches('[data-row]')) focusRow(row);
    else if (document.activeElement === document.body) document.querySelector('h1')?.focus();
  }, [prefix, id]);
}
