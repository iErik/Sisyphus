import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef } from 'react';
import { RequestError, useApi } from '../../../utils/api.ts';
import { DeleteIssue, removeIssueFromCache } from '../../../utils/issues.ts';
import { PROJECTS_KEY } from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import type { IssueTarget } from '../IssueMenu/IssueMenu.tsx';

interface DeleteIssueWindowProps {
  prefix: string;
  issue: IssueTarget;
  statusId?: string;
  isOpenStatus: boolean;
  onClose: () => void;
  onDeleted: () => void;
}

/** Confirms deleting an issue for good. Cancel is first, so it takes the focus and Enter never deletes right away. */
export function DeleteIssueWindow({ prefix, issue, statusId, isOpenStatus, onClose, onDeleted }: DeleteIssueWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    cancelRef.current?.focus();
  }, []);
  const mutationKey = ['delete-issue', prefix, issue.id];
  const isRunning = () => queryClient.isMutating({ mutationKey }) > 0;
  const mutation = useMutation({
    mutationKey,
    mutationFn: async () => {
      try {
        const { deleteIssue } = await api.query(DeleteIssue, { id: issue.id });
        removeIssueFromCache(queryClient, prefix, { id: issue.id, statusId, isOpen: isOpenStatus });
        return deleteIssue;
      } catch (error) {
        if (error instanceof RequestError && error.code === 'NOT_FOUND') {
          removeIssueFromCache(queryClient, prefix, { id: issue.id, statusId, isOpen: isOpenStatus });
          return issue.id;
        }
        throw error;
      }
    },
    onSuccess: onDeleted,
    onError: (error) => {
      if (error instanceof RequestError && ['PROJECT_ARCHIVED', 'NOT_ALLOWED'].includes(error.code ?? '')) {
        void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, prefix] });
      }
    },
  });
  const description = `“${issue.title}” is gone for good. Its ID is never used again. To keep its history, change its status to Canceled instead.`;
  const isPending = mutation.isPending;
  const submit = () => {
    if (isRunning()) return;
    mutation.mutate();
  };
  return (
    <SmallWindow title={`Delete ${issue.id}?`} description={description} staysOpen={isPending} onClose={onClose}>
      {mutation.error && (
        <div className="mt-5">
          <Notice kind="error" message={mutation.error.message} />
        </div>
      )}
      <div className="mt-7 flex justify-end gap-2">
        <Button
          ref={cancelRef}
          look="secondary"
          isBusy={isPending}
          onClick={() => {
            if (!isRunning()) onClose();
          }}
        >
          Cancel
        </Button>
        <Button look="danger" isBusy={isPending} onClick={submit}>
          {isPending ? 'Deleting…' : 'Delete issue'}
        </Button>
      </div>
    </SmallWindow>
  );
}
