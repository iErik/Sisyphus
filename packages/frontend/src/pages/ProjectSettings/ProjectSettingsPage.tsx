import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { Notice } from '../../components/Notice/Notice.tsx';
import { GeneralSection } from '../../components/ProjectSettings/GeneralSection/GeneralSection.tsx';
import { ReadOnlyGeneralSection } from '../../components/ProjectSettings/ReadOnlyGeneralSection/ReadOnlyGeneralSection.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { projectSettingsQuery } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** The settings of a project, which only admins can change. */
export function ProjectSettingsPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const settings = useQuery(projectSettingsQuery(useApi(), prefix));
  const isAdmin = useAccount().role === 'admin';
  if (settings.error instanceof RequestError && settings.error.code === 'NOT_FOUND') return <NotFoundPage />;
  return (
    <div className="mx-auto max-w-180 pt-9 pb-16">
      <h1 className="mb-8 text-[28px]/[34px] font-medium tracking-[-0.02em]">Project settings</h1>
      <LoadStatus query={settings} loading="Loading the settings…" />
      {settings.data && !isAdmin && (
        <>
          <Notice kind="locked" message="Only admins can change project settings." />
          <ReadOnlyGeneralSection project={settings.data} />
        </>
      )}
      {/* Another project starts over, but a new prefix keeps what someone is typing. */}
      {settings.data && isAdmin && <GeneralSection key={settings.data.id} project={settings.data} />}
    </div>
  );
}
