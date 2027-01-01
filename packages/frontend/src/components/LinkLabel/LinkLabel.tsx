import { projectLinkHost } from '@sisyphus/shared';
import type { ProjectLink } from '../../utils/projects.ts';
import { Icon } from '../Icon/Icon.tsx';

export function LinkLabel({ link, hostMax = 'max-w-48' }: { link: ProjectLink; hostMax?: string }) {
  const host = projectLinkHost(link.url);
  return (
    <>
      <Icon name="link" />
      {link.name ? (
        <><span className="min-w-0 flex-1 truncate">{link.name}</span><span className={`${hostMax} shrink-0 truncate text-right text-xs text-muted [direction:rtl]`}>{host}{'\u200E'}</span></>
      ) : (
        <span className="min-w-0 flex-1 truncate text-left [direction:rtl]">{host}{'\u200E'}</span>
      )}
    </>
  );
}
