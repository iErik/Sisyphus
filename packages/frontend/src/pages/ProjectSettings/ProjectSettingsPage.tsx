import { useQuery } from '@tanstack/react-query';
import { useParams } from '@tanstack/react-router';
import { Fragment } from 'react';
import { LoadStatus } from '../../components/LoadStatus/LoadStatus.tsx';
import { Notice } from '../../components/Notice/Notice.tsx';
import { ArchiveSection } from '../../components/ProjectSettings/ArchiveSection/ArchiveSection.tsx';
import { GeneralSection } from '../../components/ProjectSettings/GeneralSection/GeneralSection.tsx';
import { LinksSection } from '../../components/ProjectSettings/LinksSection/LinksSection.tsx';
import { ReadOnlyGeneralSection } from '../../components/ProjectSettings/ReadOnlyGeneralSection/ReadOnlyGeneralSection.tsx';
import { StatusSection } from '../../components/ProjectSettings/StatusSection/StatusSection.tsx';
import { RequestError, useApi } from '../../utils/api.ts';
import { projectSettingsQuery } from '../../utils/projects.ts';
import { useAccount } from '../../utils/session.ts';
import { NotFoundPage } from '../NotFound/NotFoundPage.tsx';

/** The settings of a project. Only admins can change them, and nobody can while it's archived. */
export function ProjectSettingsPage() {
  const { prefix } = useParams({ from: '/app/projects/$prefix' });
  const settings = useQuery(projectSettingsQuery(useApi(), prefix));
  const isAdmin = useAccount().role === 'admin';
  const canChange = isAdmin && !settings.data?.archivedAt;
  if (settings.error instanceof RequestError && settings.error.code === 'NOT_FOUND') return <NotFoundPage />;
  return (
    <div className="mx-auto w-full max-w-180 pt-9 pb-16">
      <h1 tabIndex={-1} className="mb-8 outline-none text-[28px]/[34px] font-medium tracking-[-0.02em]">Project settings</h1>
      <LoadStatus query={settings} loading="Loading the settings…" />
      {/* The strip above the page already says why nobody can change an archived one. */}
      {settings.data && !isAdmin && !settings.data.archivedAt && (
        <Notice kind="locked" message="Only admins can change project settings." />
      )}
      {settings.data && !canChange && (
        <>
          <ReadOnlyGeneralSection project={settings.data} />
          <LinksSection project={settings.data} canChange={false} />
          <StatusSection project={settings.data} canChange={false} />
        </>
      )}
      {/* Another project starts over, but a new prefix keeps what someone is typing. */}
      {settings.data && canChange && (
        <Fragment key={settings.data.id}>
          <GeneralSection project={settings.data} />
          <LinksSection project={settings.data} canChange />
          <StatusSection project={settings.data} canChange />
          <ArchiveSection project={settings.data} />
        </Fragment>
      )}
    </div>
  );
}
