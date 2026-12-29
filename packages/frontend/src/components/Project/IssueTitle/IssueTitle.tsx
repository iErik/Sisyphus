import type { StatusWithIssues } from '../../../utils/issues.ts';

const LOOKS: Partial<Record<StatusWithIssues['category'], string>> = {
  DONE: 'text-muted',
  CANCELED: 'text-muted line-through',
};

interface IssueTitleProps {
  title: string;
  category: StatusWithIssues['category'];
}

/** The title of an issue wherever it's listed. It shows the category, because any status can have any color. */
export function IssueTitle({ title, category }: IssueTitleProps) {
  return <span className={LOOKS[category]}>{title}</span>;
}
