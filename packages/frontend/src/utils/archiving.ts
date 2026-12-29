import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { graphql } from '../graphql/index.ts';
import { useApi } from './api.ts';
import { updateProject, type Project } from './projects.ts';

const ArchiveProject = graphql(`
  mutation ArchiveProject($id: ID!) {
    project: archiveProject(id: $id) {
      id
      name
      color
      prefix
      archivedAt
      openIssueCount
      hasIssues
    }
  }
`);

const RestoreProject = graphql(`
  mutation RestoreProject($id: ID!) {
    project: restoreProject(id: $id) {
      id
      name
      color
      prefix
      archivedAt
      openIssueCount
      hasIssues
    }
  }
`);

/** Archives or restores a project, only for admins. Then every page shows it. */
function useArchiving(document: typeof ArchiveProject | typeof RestoreProject, { id, prefix }: Project) {
  const api = useApi();
  const queryClient = useQueryClient();
  const router = useRouter();
  const mutationKey = ['archiving', id];
  const { mutate, error } = useMutation({
    mutationKey,
    mutationFn: async () => {
      const { project } = await api.query(document, { id });
      await updateProject(queryClient, router, prefix, project);
    },
  });
  // Also when someone left the page meanwhile and came back.
  const isPending = useIsMutating({ mutationKey }) > 0;
  /** Asks the client, because `isPending` only knows about a first click after the next render. */
  const isRunning = () => queryClient.isMutating({ mutationKey }) > 0;
  return {
    isPending,
    error,
    isRunning,
    start: () => {
      if (!isRunning()) mutate();
    },
  };
}

export const useArchive = (project: Project) => useArchiving(ArchiveProject, project);
export const useRestore = (project: Project) => useArchiving(RestoreProject, project);
