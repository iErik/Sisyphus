import { isSameStatusName, STATUS_LIMITS, statusDetails } from '@sisyphus/shared';
import { useIsMutating, useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import type { StatusCategory, StatusColor } from '../../../graphql/graphql.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { PROJECTS_KEY, type ProjectSettings } from '../../../utils/projects.ts';
import { addStatusToCache, AddStatus, changeStatusInCache, ChangeStatus, DEFAULT_STATUS_COLORS, deleteStatusKey, formatIssueCount, MoveStatus, nameStatusColor, reorderStatusesInCache, STATUS_CATEGORIES, STATUS_CATEGORY_NAMES, STATUS_COLORS, type Status } from '../../../utils/statuses.ts';
import { Button } from '../../Button/Button.tsx';
import { DragSortHandle, DragSortItem, DragSortList } from '../../DragSort/DragSort.tsx';
import { FieldNote } from '../../FieldNote/FieldNote.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { Tooltip } from '../../Tooltip/Tooltip.tsx';
import { DeleteStatusWindow } from './DeleteStatusWindow/DeleteStatusWindow.tsx';
import { StatusSwatch } from './StatusSwatch/StatusSwatch.tsx';

const ITEM_LOOK = 'rounded-2xl px-3.5 py-2.75 outline-none data-highlighted:bg-menu-highlight data-disabled:text-disabled';
const LIMIT_NOTE = `A project can have at most ${STATUS_LIMITS.perProject.toString()} statuses.`;
const NAME_PROBLEM = `The name must have 1 to ${STATUS_LIMITS.name.max.toString()} characters, on one line.`;
type NewEditing = { kind: 'add'; category: StatusCategory } | { kind: 'rename' | 'color'; status: Status };
type Editing = NewEditing & { id: number };
type SaveDetails = { kind: 'add'; category: StatusCategory; name: string; color: StatusColor } | { kind: 'change'; id: string; name?: string; color?: StatusColor };
type MoveDetails = { id: string; below: string | null; previous: Status[] };

/** The statuses of a project, grouped by category. Each change saves on its own. */
export function StatusSection({ project, canChange }: { project: ProjectSettings; canChange: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const limitId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const editingId = useRef(0);
  const editorRef = useRef<HTMLLIElement>(null);
  const addRefs = useRef(new Map<StatusCategory, HTMLButtonElement>());
  const actionRefs = useRef(new Map<string, HTMLButtonElement>());
  const orderBeforeLift = useRef<Status[] | undefined>(undefined);
  const skipMenuFocus = useRef(false);
  const focusGone = useRef<string | undefined>(undefined);
  const [editing, setEditing] = useState<Editing>();
  const [deletingId, setDeletingId] = useState<string>();
  const saveKey = ['save-status', project.id];
  const moveKey = ['move-status', project.id];
  const deleteKey = deleteStatusKey(project.id);
  const isDeleting = useIsMutating({ mutationKey: deleteKey }) > 0;
  const isSaving = useIsMutating({ mutationKey: saveKey }) > 0 || isDeleting;
  const isMoving = useIsMutating({ mutationKey: moveKey }) > 0;
  const isFull = project.statuses.length >= STATUS_LIMITS.perProject;

  const reloadIfStale = (error: Error) => {
    const stale = ['NOT_FOUND', 'PLACE_GONE', 'TOO_MANY_STATUSES', 'PROJECT_ARCHIVED', 'NOT_ALLOWED', 'STATUS_NAME_IN_USE'];
    if (error instanceof RequestError && stale.includes(error.code ?? '')) void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, project.prefix] });
  };

  const closeEditor = () => {
    const restoresFocus = editorRef.current?.contains(document.activeElement);
    const previous = editing;
    flushSync(() => { setEditing(undefined); });
    if (!restoresFocus || document.activeElement !== document.body) return;
    const target = previous?.kind === 'add' ? addRefs.current.get(previous.category) : previous ? actionRefs.current.get(previous.status.id) : undefined;
    (target ?? headingRef.current)?.focus();
  };

  const save = useMutation({
    mutationKey: saveKey,
    mutationFn: async (details: SaveDetails) => {
      if (details.kind === 'add') {
        const { addStatus } = await api.query(AddStatus, { projectId: project.id, category: details.category, name: details.name, color: details.color });
        addStatusToCache(queryClient, project.prefix, addStatus);
      } else {
        const { changeStatus } = await api.query(ChangeStatus, { id: details.id, ...(details.name !== undefined && { name: details.name }), ...(details.color !== undefined && { color: details.color }) });
        changeStatusInCache(queryClient, project.prefix, changeStatus);
      }
    },
    onSuccess: closeEditor,
    onError: reloadIfStale,
  });

  const move = useMutation({
    mutationKey: moveKey,
    mutationFn: async ({ id, below }: MoveDetails) => {
      await api.query(MoveStatus, { id, below });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...PROJECTS_KEY, project.prefix] });
    },
    onError: (error, { previous }) => {
      reorderStatusesInCache(queryClient, project.prefix, previous);
      reloadIfStale(error);
    },
  });

  const openEditor = (next: NewEditing) => {
    if (queryClient.isMutating({ mutationKey: saveKey }) > 0 || queryClient.isMutating({ mutationKey: moveKey }) > 0 || queryClient.isMutating({ mutationKey: deleteKey }) > 0) return;
    save.reset();
    editingId.current += 1;
    setEditing({ ...next, id: editingId.current });
  };

  const openDelete = (status: Status): boolean => {
    if (status.isBacklog || queryClient.isMutating({ mutationKey: saveKey }) > 0 || queryClient.isMutating({ mutationKey: moveKey }) > 0 || queryClient.isMutating({ mutationKey: deleteKey }) > 0) return false;
    save.reset();
    setEditing(undefined);
    setDeletingId(status.id);
    return true;
  };

  const closeDelete = (id: string) => {
    flushSync(() => { setDeletingId(undefined); });
    actionRefs.current.get(id)?.focus();
  };

  const finishDelete = () => {
    flushSync(() => { setDeletingId(undefined); });
    headingRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (deletingId === undefined) return;
    if (canChange && project.statuses.some((status) => status.id === deletingId)) return;
    if (focusGone.current === deletingId) return;
    focusGone.current = deletingId;
    headingRef.current?.focus();
  }, [canChange, deletingId, project.statuses]);

  const deleting = deletingId === undefined ? undefined : project.statuses.find((status) => status.id === deletingId);
  const cannotAdd = isFull || isSaving || isMoving || deletingId !== undefined;
  const cannotMove = editing !== undefined || isSaving || isMoving || deletingId !== undefined;
  const editingRow = editing && editing.kind !== 'add' ? editing : undefined;

  const moveInCategory = (category: StatusCategory, nextMovable: Status[], moved: Status, below: string | null) => {
    if (cannotMove) return;
    const previous = orderBeforeLift.current ?? project.statuses;
    orderBeforeLift.current = undefined;
    const backlog = category === 'NOT_STARTED' ? project.statuses.filter((status) => status.isBacklog) : [];
    const categoryOrder = category === 'NOT_STARTED' ? [...backlog, ...nextMovable] : nextMovable;
    const next = mergeCategoryOrder(project.statuses, category, categoryOrder);
    move.reset();
    reorderStatusesInCache(queryClient, project.prefix, next);
    move.mutate({ id: moved.id, below, previous });
  };
  const cancelMove = () => {
    const previous = orderBeforeLift.current;
    orderBeforeLift.current = undefined;
    if (!previous) return;
    const unchanged = project.statuses.length === previous.length && project.statuses.every((status, index) => status.id === previous[index]?.id);
    if (!unchanged) reorderStatusesInCache(queryClient, project.prefix, previous);
  };

  const rowContent = (status: Status) => (
    <>
      <StatusSwatch color={status.color} />
      <span className="min-w-0 flex-1 truncate">{status.name}</span>
      <span className="shrink-0 text-[13px]/[18.2px] text-muted">{formatIssueCount(status.issueCount)}</span>
      {canChange && (
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger ref={(button) => { if (button) actionRefs.current.set(status.id, button); else actionRefs.current.delete(status.id); }} aria-label={`Actions for ${status.name}`} className="grid size-8 shrink-0 place-items-center rounded-full text-muted outline-primary hover:bg-plain-button-hovered focus-visible:outline-2 data-[state=open]:bg-plain-button-hovered"><Icon name="more" /></DropdownMenu.Trigger>
          <DropdownMenu.Content align="end" alignOffset={4} onCloseAutoFocus={(event) => {
            if (!skipMenuFocus.current) return;
            skipMenuFocus.current = false;
            event.preventDefault();
          }} className="z-10 grid w-44 gap-0.5 rounded-3xl glass-menu p-2 outline-none">
            <DropdownMenu.Item disabled={isSaving || isMoving} className={ITEM_LOOK} onSelect={() => { openEditor({ kind: 'rename', status }); }}>Rename</DropdownMenu.Item>
            <DropdownMenu.Item disabled={isSaving || isMoving} className={ITEM_LOOK} onSelect={() => { openEditor({ kind: 'color', status }); }}>Change color</DropdownMenu.Item>
            <DropdownMenu.Item disabled={isSaving || isMoving || status.isBacklog} className={ITEM_LOOK} onSelect={() => { skipMenuFocus.current = openDelete(status); }}>
              <span>Delete</span>
              {status.isBacklog && <span className="mt-0.5 block text-xs text-muted">A project needs at least one status.</span>}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      )}
    </>
  );

  const renderRow = (status: Status, draggable: boolean) => {
    if (canChange && editingRow?.status.id === status.id) {
      return (
        <li key={status.id} ref={editorRef} className="px-2.5 py-1.5">
          <StatusForm key={editingRow.id} editing={editingRow} statuses={project.statuses} save={save} saveKey={saveKey} onClose={closeEditor} />
        </li>
      );
    }
    if (!canChange) return <li key={status.id} className="flex h-12 items-center gap-2.5 rounded-2xl px-2.5">{rowContent(status)}</li>;
    if (!draggable) {
      return (
        <li key={status.id} className="flex h-12 items-center gap-2.5 rounded-2xl px-2.5">
          <span aria-hidden="true" className="size-8 shrink-0" />
          {rowContent(status)}
        </li>
      );
    }
    return (
      <DragSortItem key={status.id} id={status.id} disabled={cannotMove}>
        {({ setNodeRef, style, isDragging, handle }) => (
          <li ref={setNodeRef} style={style} className={`flex h-12 items-center gap-2.5 rounded-2xl px-2.5 ${isDragging ? 'relative z-10 bg-card shadow-menu' : ''}`}>
            <DragSortHandle {...handle} label={status.name} disabled={cannotMove} />
            {rowContent(status)}
          </li>
        )}
      </DragSortItem>
    );
  };

  return (
    <PageSection title="Statuses" titleRef={headingRef} description="The board shows statuses in this order." contents="rows">
      <span id={limitId} className="sr-only">{LIMIT_NOTE}</span>
      <div className="grid gap-3.5">
        {STATUS_CATEGORIES.map((category) => {
          const categoryStatuses = project.statuses.filter((status) => status.category === category);
          const backlog = category === 'NOT_STARTED' ? categoryStatuses.filter((status) => status.isBacklog) : [];
          const movable = category === 'NOT_STARTED' ? categoryStatuses.filter((status) => !status.isBacklog) : categoryStatuses;
          const addHere = editing?.kind === 'add' && editing.category === category;
          const addRow = canChange && addHere ? (
            <li ref={editorRef} className="px-2.5 py-1.5">
              <StatusForm key={editing.id} editing={editing} statuses={project.statuses} save={save} saveKey={saveKey} onClose={closeEditor} />
            </li>
          ) : null;
          const list = (
            <ul className="grid gap-0.5">
              {backlog.map((status) => renderRow(status, false))}
              {movable.map((status) => renderRow(status, canChange && movable.length > 0))}
              {addRow}
            </ul>
          );
          return (
            <div key={category} className="grid gap-0.5">
              <div className="flex min-h-8 items-center justify-between gap-3 px-2.5">
                <h3 className="text-[13px]/[18.2px] font-semibold text-muted">{STATUS_CATEGORY_NAMES[category]}</h3>
                {canChange && (
                  <Tooltip text={LIMIT_NOTE} isNeeded={() => isFull}>
                    <button ref={(button) => { if (button) addRefs.current.set(category, button); else addRefs.current.delete(category); }} type="button" aria-disabled={cannotAdd} aria-describedby={isFull ? limitId : undefined} onClick={() => { if (!cannotAdd) openEditor({ kind: 'add', category }); }} className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px]/[18.2px] outline-primary focus-visible:outline-2 ${cannotAdd ? 'text-disabled' : 'hover:bg-plain-button-hovered'}`}><Icon name="plus" />Add status</button>
                  </Tooltip>
                )}
              </div>
              {canChange && movable.length > 0 ? (
                <DragSortList
                  items={movable}
                  labelOf={(status) => status.name}
                  kind="status"
                  onMove={(next, moved, below) => { moveInCategory(category, next, moved, below); }}
                  onDragStart={() => { orderBeforeLift.current = project.statuses; }}
                  onDragCancel={cancelMove}
                >
                  {() => list}
                </DragSortList>
              ) : list}
            </div>
          );
        })}
      </div>
      {canChange && deleting && (
        <DeleteStatusWindow
          key={deleting.id}
          project={project}
          status={deleting}
          onClose={() => { closeDelete(deleting.id); }}
          onDeleted={finishDelete}
        />
      )}
      {move.error && <div className="mt-3"><Notice kind="error" message={move.error.message} /></div>}
    </PageSection>
  );
}

/** Replaces the slots of one category in the global status order with its new order. */
function mergeCategoryOrder(all: Status[], category: StatusCategory, ordered: Status[]): Status[] {
  const next = [...all];
  const slots: number[] = [];
  all.forEach((status, index) => { if (status.category === category) slots.push(index); });
  if (slots.length !== ordered.length) return next;
  slots.forEach((slot, index) => {
    const status = ordered[index];
    if (status) next[slot] = status;
  });
  return next;
}

function StatusForm({ editing, statuses, save, saveKey, onClose }: { editing: Editing; statuses: Status[]; save: UseMutationResult<void, Error, SaveDetails>; saveKey: string[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const status = editing.kind === 'add' ? undefined : editing.status;
  const category = editing.kind === 'add' ? editing.category : editing.status.category;
  const noteId = `${useId()}-note`;
  const paletteId = useId();
  const paletteLabelId = useId();
  const [name, setName] = useState(status?.name ?? '');
  const [color, setColor] = useState<StatusColor>(status?.color ?? DEFAULT_STATUS_COLORS[category]);
  const [paletteOpen, setPaletteOpen] = useState(editing.kind === 'color');
  const [localError, setLocalError] = useState<string>();
  const nameRef = useRef<HTMLInputElement>(null);
  const colorButtonRef = useRef<HTMLButtonElement>(null);
  const colorRefs = useRef(new Map<StatusColor, HTMLButtonElement>());
  const problem = localError ?? save.error?.message;
  const isMutating = useIsMutating({ mutationKey: saveKey }) > 0;
  const isSaving = save.isPending || isMutating;

  useEffect(() => {
    if (paletteOpen) colorRefs.current.get(color)?.focus();
  }, [paletteOpen, color]);

  const clearError = () => {
    setLocalError(undefined);
    if (save.isError) save.reset();
  };
  const chooseColor = (chosen: StatusColor) => { clearError(); setColor(chosen); };
  const closePalette = () => { flushSync(() => { setPaletteOpen(false); }); colorButtonRef.current?.focus(); };

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving || queryClient.isMutating({ mutationKey: saveKey }) > 0) return;
    const parsed = statusDetails.safeParse({ name });
    const holder = parsed.success ? statuses.find((one) => one.id !== status?.id && isSameStatusName(one.name, parsed.data.name)) : undefined;
    const error = !parsed.success ? NAME_PROBLEM : holder ? `This project already has a status named “${holder.name}”.` : undefined;
    save.reset();
    flushSync(() => { setLocalError(error); });
    if (error || !parsed.success) { nameRef.current?.focus(); return; }
    const trimmed = parsed.data.name;
    if (editing.kind === 'add') {
      setPaletteOpen(false);
      save.mutate({ kind: 'add', category, name: trimmed, color });
      return;
    }
    const changes = { ...(trimmed !== editing.status.name && { name: trimmed }), ...(color !== editing.status.color && { color }) };
    if (Object.keys(changes).length === 0) onClose();
    else { setPaletteOpen(false); save.mutate({ kind: 'change', id: editing.status.id, ...changes }); }
  };

  const moveColor = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = STATUS_COLORS.indexOf(color);
    let next: number | undefined;
    if (event.key === 'ArrowLeft') next = (current + 7) % 8;
    else if (event.key === 'ArrowRight') next = (current + 1) % 8;
    else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') next = (current + 4) % 8;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = 7;
    if (next === undefined) return;
    event.preventDefault();
    const chosen = STATUS_COLORS[next];
    if (!chosen) return;
    chooseColor(chosen);
    colorRefs.current.get(chosen)?.focus();
  };

  return (
    <form noValidate onSubmit={submit} onKeyDown={(event) => {
      if (event.key !== 'Escape') return;
      if (paletteOpen) { event.stopPropagation(); closePalette(); }
      else if (!isSaving) { event.stopPropagation(); onClose(); }
    }}>
      <div className="flex items-start gap-2.5">
        <div className="relative mt-0.5 shrink-0" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setPaletteOpen(false); }}>
          <button ref={colorButtonRef} type="button" aria-label={`Color: ${nameStatusColor(color)}`} aria-expanded={paletteOpen} aria-controls={paletteOpen ? paletteId : undefined} aria-disabled={isSaving} onClick={() => { if (!isSaving) setPaletteOpen(!paletteOpen); }} className="block rounded-[13px] outline-offset-2 outline-primary focus-visible:outline-2">
            <StatusSwatch color={color} selected={paletteOpen} />
          </button>
          {paletteOpen && (
            <div id={paletteId} className="absolute top-full left-0 z-20 mt-1 flex w-54 flex-col gap-2.5 rounded-[22px] p-3.5 glass-menu">
              <p id={paletteLabelId} className="text-[13px]/[18.2px] font-semibold text-muted">Color</p>
              <div role="radiogroup" aria-labelledby={paletteLabelId} onKeyDown={moveColor} className="grid w-47 grid-cols-4 gap-1">
                {STATUS_COLORS.map((option) => (
                  <button key={option} ref={(button) => { if (button) colorRefs.current.set(option, button); else colorRefs.current.delete(option); }} type="button" role="radio" aria-checked={option === color} aria-label={nameStatusColor(option)} tabIndex={option === color ? 0 : -1} onClick={() => { chooseColor(option); closePalette(); }} className="rounded-[13px] outline-offset-2 outline-primary focus-visible:outline-2">
                    <StatusSwatch color={option} selected={option === color} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <input ref={nameRef} aria-label="Status name" aria-invalid={problem !== undefined} aria-describedby={problem ? noteId : undefined} autoComplete="off" autoFocus={editing.kind !== 'color'} readOnly={isSaving} value={name} onChange={(event) => { setName(event.target.value); clearError(); }} className={`h-9 w-full min-w-0 rounded-[14px] px-3.25 outline-none ${problem ? 'field-box-error' : 'field-box'}`} />
          <FieldNote id={noteId} help={undefined} error={problem} />
        </div>
        <Button look="secondary" isBusy={isSaving} onClick={() => { if (!isSaving) onClose(); }}>Cancel</Button>
        <Button type="submit" look="main" isBusy={isSaving}>{isSaving ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  );
}

