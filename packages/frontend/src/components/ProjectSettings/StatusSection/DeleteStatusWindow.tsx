import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useId, useState } from 'react';
import { RequestError, useApi } from '../../../utils/api.ts';
import { PROJECTS_KEY, type ProjectSettings } from '../../../utils/projects.ts';
import { deleteStatusInCache, DeleteStatus, deleteStatusKey, STATUS_CATEGORIES, STATUS_CATEGORY_NAMES, type Status } from '../../../utils/statuses.ts';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { SmallWindow } from '../../SmallWindow/SmallWindow.tsx';
import { StatusSwatch } from './StatusSwatch.tsx';

type DeleteAction =
  | { kind: 'none' }
  | { kind: 'move'; targetId: string }
  | { kind: 'delete'; expectedIssues: number };

const CHOICE_LOOK = 'relative flex cursor-pointer items-start gap-2.5 rounded-2xl field-box px-3.5 py-3 outline-primary has-checked:border-primary has-checked:bg-input-focused has-focus-visible:outline-2';
const ITEM_LOOK = 'flex h-10 items-center gap-2 rounded-2xl px-2.5 outline-none data-highlighted:bg-menu-highlight';
const STALE_CODES = ['NOT_ALLOWED', 'PROJECT_ARCHIVED', 'NOT_FOUND', 'STATUS_UNKNOWN', 'BACKLOG_UNDELETABLE', 'INVALID_INPUT'];
const issueNumber = new Intl.NumberFormat('en'), formatIssueCount = (count: number) => issueNumber.format(count);

interface DeleteStatusWindowProps {
  project: ProjectSettings;
  status: Status;
  onClose: () => void;
  onDeleted: () => void;
}

/** Confirms deleting a status, and chooses where its issues go or whether they go too. */
export function DeleteStatusWindow({ project, status, onClose, onDeleted }: DeleteStatusWindowProps) {
  const api = useApi();
  const queryClient = useQueryClient();
  const id = useId();
  const targetLabelId = `${id}-target-label`;
  const targetTriggerId = `${id}-target`;
  const count = status.issueCount;
  const options = project.statuses.filter((one) => one.id !== status.id);
  const suggested = suggestedTarget(status, project.statuses);
  const [chosenTargetId, setChosenTargetId] = useState(() => suggested?.id ?? '');
  const [choice, setChoice] = useState<'move' | 'delete'>('move');
  const target = options.find((one) => one.id === chosenTargetId) ?? suggested ?? options[0];
  const mutationKey = deleteStatusKey(project.id);
  const mutation = useMutation({
    mutationKey,
    mutationFn: async (action: DeleteAction) => {
      const variables = action.kind === 'move' ? { id: status.id, moveTo: action.targetId } : action.kind === 'delete' ? { id: status.id, expectedIssues: action.expectedIssues } : { id: status.id };
      try {
        const { deleteStatus } = await api.query(DeleteStatus, variables);
        deleteStatusInCache(queryClient, project.prefix, status, action.kind === 'move' ? action.targetId : undefined);
        return deleteStatus;
      } catch (error) {
        if (error instanceof RequestError && error.code !== undefined) {
          if (error.code === 'STATUS_ISSUES_CHANGED') await queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, project.prefix] });
          else if (STALE_CODES.includes(error.code)) void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, project.prefix] });
        }
        throw error;
      }
    },
    onSuccess: onDeleted,
    onError: (error) => {
      if (error instanceof RequestError && error.code === 'STATUS_ISSUES_CHANGED') setChoice('move');
    },
  });
  const isRunning = () => queryClient.isMutating({ mutationKey }) > 0;
  const isPending = mutation.isPending;
  const issues = `${formatIssueCount(count)} ${count === 1 ? 'issue' : 'issues'}`;
  const description = count === 0
    ? 'This status has no issues. Deleting it can’t be undone.'
    : `${issues} ${count === 1 ? 'has' : 'have'} this status. Choose whether to move ${count === 1 ? 'it' : 'them'} to another status or delete ${count === 1 ? 'it' : 'them'} too.`;
  const buttonLabel = count === 0
    ? 'Delete status'
    : choice === 'move'
      ? count === 1 ? 'Move issue and delete' : `Move ${formatIssueCount(count)} issues and delete`
      : `Delete status and ${formatIssueCount(count)} ${count === 1 ? 'issue' : 'issues'}`;

  const submit = () => {
    if (isRunning()) return;
    const action: DeleteAction = count === 0
      ? { kind: 'none' }
      : choice === 'move' && target !== undefined
        ? { kind: 'move', targetId: target.id }
        : { kind: 'delete', expectedIssues: count };
    mutation.mutate(action);
  };

  const statuses = STATUS_CATEGORIES.map((category) => {
    const found = options.filter((one) => one.category === category);
    if (found.length === 0) return null;
    return (
      <DropdownMenu.Group key={category}>
        <DropdownMenu.Label className="px-3.5 pt-2 pb-1 text-xs text-muted">{STATUS_CATEGORY_NAMES[category]}</DropdownMenu.Label>
        {found.map((option) => (
          <DropdownMenu.RadioItem key={option.id} value={option.id} className={ITEM_LOOK}>
            <StatusSwatch color={option.color} />
            <span className="min-w-0 flex-1 truncate">{option.name}</span>
            <DropdownMenu.ItemIndicator>
              <Icon name="check" />
            </DropdownMenu.ItemIndicator>
          </DropdownMenu.RadioItem>
        ))}
      </DropdownMenu.Group>
    );
  });

  return (
    <SmallWindow title={`Delete ${status.name}?`} description={description} staysOpen={isPending} onClose={onClose}>
      {count > 0 && (
        <fieldset className="mt-6 grid gap-2">
          <legend className="sr-only">What happens to the issues?</legend>
          <label className={CHOICE_LOOK}>
            <input type="radio" name={`${id}-choice`} className="sr-only" checked={choice === 'move'} onChange={() => { setChoice('move'); }} />
            <ChoiceMark checked={choice === 'move'} />
            <span className="min-w-0 flex-1 text-[14px] font-semibold">Move {count === 1 ? 'it' : 'them'} to another status</span>
          </label>
          {choice === 'move' && target && (
            <div className="ml-6">
              <span id={targetLabelId} className="text-xs font-semibold">Move issues to</span>
              <DropdownMenu.Root modal={false}>
                <DropdownMenu.Trigger
                  id={targetTriggerId}
                  aria-labelledby={`${targetLabelId} ${targetTriggerId}`}
                  disabled={isPending}
                  className="mt-2 flex h-11 w-full items-center gap-1.5 rounded-2xl field-box pl-2 pr-3.75 outline-primary focus-visible:outline-2 disabled:text-disabled"
                >
                  <StatusSwatch color={target.color} />
                  <span className="min-w-0 flex-1 truncate text-left">{target.name}</span>
                  <Icon name="chevron" />
                </DropdownMenu.Trigger>
                <DropdownMenu.Content sideOffset={6} className="z-20 max-h-80 w-(--radix-dropdown-menu-trigger-width) overflow-y-auto rounded-3xl glass-menu p-2 outline-none scrollbar-quiet">
                  <DropdownMenu.RadioGroup value={target.id} onValueChange={setChosenTargetId}>
                    {statuses}
                  </DropdownMenu.RadioGroup>
                </DropdownMenu.Content>
              </DropdownMenu.Root>
            </div>
          )}
          <label className={CHOICE_LOOK}>
            <input type="radio" name={`${id}-choice`} className="sr-only" checked={choice === 'delete'} onChange={() => { setChoice('delete'); }} />
            <ChoiceMark checked={choice === 'delete'} />
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold">Delete {count === 1 ? 'the issue' : `the ${formatIssueCount(count)} issues`} too</span>
              <span className="mt-0.5 block text-xs text-muted">They can’t be restored.</span>
            </span>
          </label>
        </fieldset>
      )}
      {mutation.error && (
        <div className="mt-5">
          <Notice kind="error" message={mutation.error.message} />
        </div>
      )}
      <div className="mt-7 flex justify-end gap-2">
        <Button look="secondary" isBusy={isPending} onClick={() => { if (!isRunning()) onClose(); }}>
          Cancel
        </Button>
        <Button look="danger" isBusy={isPending} onClick={submit}>
          {isPending ? 'Deleting…' : buttonLabel}
        </Button>
      </div>
    </SmallWindow>
  );
}

function ChoiceMark({ checked }: { checked: boolean }) {
  return (
    <span aria-hidden="true" className={`mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border ${checked ? 'border-primary' : 'border-round-line'}`}>
      {checked && <span className="size-2 rounded-full bg-primary" />}
    </span>
  );
}

/** The previous status in the same category, else the next one, else Backlog. */
function suggestedTarget(status: Status, statuses: Status[]): Status | undefined {
  const same = statuses.filter((one) => one.category === status.category);
  const index = same.findIndex((one) => one.id === status.id);
  return same[index - 1] ?? same[index + 1] ?? statuses.find((one) => one.isBacklog && one.id !== status.id);
}
