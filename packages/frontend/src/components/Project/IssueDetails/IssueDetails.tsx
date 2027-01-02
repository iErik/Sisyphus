import type { UseQueryResult } from '@tanstack/react-query';
import type { KnownIssue } from '../../../utils/issue.ts';
import { Button } from '../../Button/Button.tsx';
import { LoadStatus } from '../../LoadStatus/LoadStatus.tsx';
import { Markdown } from '../Markdown/Markdown.tsx';

interface IssuePartProps {
  issue: KnownIssue | undefined;
  query: UseQueryResult;
  isLost: boolean;
}

/** The description of an issue, with its loading, failed and unreachable states. */
export function IssueDescription({ issue, query, isLost }: IssuePartProps) {
  return (
    <>
      {issue?.description && <Markdown text={issue.description} placeholder={<DescriptionPlaceholder />} />}
      {isLost && query.data === undefined && (
        <p className="text-muted">
          {issue ? 'The description' : 'This issue'} isn’t loaded yet. It appears here as soon as the server can be reached.
        </p>
      )}
      {!isLost && <LoadStatus query={query} loading="Loading the issue…" isLoadingHidden />}
      {!isLost && query.data === undefined && query.isFetching && <DescriptionPlaceholder />}
    </>
  );
}

/** What the panel and the large window show for an issue that doesn't exist. */
export function MissingIssue({ viewName, onBack }: { viewName: string; onBack: () => void }) {
  return (
    <div className="grid flex-1 place-content-center justify-items-center p-6 text-center">
      <h2 className="text-[27px]/[31px] font-medium tracking-[-0.02em]">This issue doesn’t exist</h2>
      <p className="mt-2.5 mb-5 text-muted">It may have been deleted, or the link may be wrong.</p>
      <Button look="main" onClick={onBack}>
        Back to the {viewName}
      </Button>
    </div>
  );
}

/** Gray shapes in the form of a text, if it takes a while to load. Screen readers skip them. */
export function DescriptionPlaceholder() {
  return (
    <div aria-hidden="true" className="grid animate-appear-late gap-3 *:h-3 *:rounded-full *:bg-placeholder">
      <div className="w-full" />
      <div className="w-11/12" />
      <div className="w-2/3" />
    </div>
  );
}
