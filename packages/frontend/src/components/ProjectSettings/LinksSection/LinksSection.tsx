import { normalizeProjectLinkUrl, PROJECT_LINK_LIMITS, projectLinkDetails, projectLinkHost } from '@sisyphus/shared';
import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useId, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { PROJECTS_KEY, updateProjectLinks, type ProjectLink, type ProjectSettings } from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { DragSortHandle, DragSortItem, DragSortList } from '../../DragSort/DragSort.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { LinkLabel } from '../../LinkLabel/LinkLabel.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { TextField } from '../../TextField/TextField.tsx';
import { Tooltip } from '../../Tooltip/Tooltip.tsx';

const AddProjectLink = graphql(`mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) { addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }`);
const ChangeProjectLink = graphql(`mutation ChangeProjectLink($id: ID!, $url: String, $name: String) { changeProjectLink(id: $id, url: $url, name: $name) { id name url } }`);
const RemoveProjectLink = graphql(`mutation RemoveProjectLink($id: ID!) { removeProjectLink(id: $id) { id } }`);
const MoveProjectLink = graphql(`mutation MoveProjectLink($id: ID!, $below: ID) { moveProjectLink(id: $id, below: $below) { id } }`);

const ITEM_LOOK = 'rounded-2xl px-3.5 py-2.75 outline-none data-highlighted:bg-menu-highlight';
const LIMIT_NOTE = `A project can have at most ${PROJECT_LINK_LIMITS.perProject.toString()} links.`;
const LINK_GONE = 'This link is no longer there.';
const labelOfLink = (link: ProjectLink) => link.name ?? projectLinkHost(link.url);
type LinkChange = { id: string; url?: string; name?: string } | { url: string; name?: string };
type MoveLink = { id: string; below: string | null; previous: ProjectLink[] };

/** The links of a project, shown in its menu. Each change saves on its own, without "Save changes". */
export function LinksSection({ project, canChange }: { project: ProjectSettings; canChange: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const limitId = useId();
  const [editing, setEditing] = useState<{ link?: ProjectLink }>();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<HTMLLIElement>(null);
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const removedFocus = useRef<string | undefined>(undefined);
  const orderBeforeLift = useRef<ProjectLink[] | undefined>(undefined);
  const isFull = project.links.length >= PROJECT_LINK_LIMITS.perProject;
  const reloadIfStale = (error: Error) => {
    if (error instanceof RequestError && (error.code === 'NOT_FOUND' || error.code === 'PLACE_GONE' || error.code === 'TOO_MANY_LINKS')) {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
    }
  };

  const closeEditor = () => {
    const restoresFocus = editorRef.current?.contains(document.activeElement);
    const id = editing?.link?.id;
    flushSync(() => { setEditing(undefined); });
    if (restoresFocus && document.activeElement === document.body) {
      (id === undefined ? addRef.current : actions.current.get(id) ?? headingRef.current)?.focus();
    }
  };

  const save = useMutation({
    mutationFn: async (details: LinkChange) => {
      if ('id' in details) {
        const { changeProjectLink } = await api.query(ChangeProjectLink, details);
        updateProjectLinks(queryClient, project, (links) => links.map((link) => (link.id === changeProjectLink.id ? changeProjectLink : link)));
      } else {
        const { addProjectLink } = await api.query(AddProjectLink, { projectId: project.id, ...details });
        updateProjectLinks(queryClient, project, (links) => links.some(({ id }) => id === addProjectLink.id) ? links : [...links, addProjectLink]);
      }
    },
    onSuccess: closeEditor,
    onError: reloadIfStale,
  });

  const rememberRemovedFocus = (id: string) => {
    const row = actions.current.get(id)?.closest('li');
    if (row?.contains(document.activeElement)) removedFocus.current = id;
  };
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api.query(RemoveProjectLink, { id });
    },
    onSuccess: (_, id) => {
      rememberRemovedFocus(id);
      updateProjectLinks(queryClient, project, (links) => links.filter((link) => link.id !== id));
    },
    onError: (error, id) => {
      if (error instanceof RequestError && error.code === 'NOT_FOUND') rememberRemovedFocus(id);
      reloadIfStale(error);
    },
  });
  const move = useMutation({
    mutationFn: async ({ id, below }: MoveLink) => {
      await api.query(MoveProjectLink, { id, below });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
    },
    onError: (error, { previous }) => {
      updateProjectLinks(queryClient, project, () => previous, false);
      reloadIfStale(error);
    },
  });
  useLayoutEffect(() => {
    if (!removedFocus.current || project.links.some(({ id }) => id === removedFocus.current)) return;
    removedFocus.current = undefined;
    if (document.activeElement === document.body) headingRef.current?.focus();
  }, [project.links]);

  const openEditor = (link?: ProjectLink) => {
    if (save.isPending || move.isPending) return;
    if (!remove.isPending) remove.reset();
    save.reset();
    setEditing(link ? { link } : {});
  };
  const cannotAdd = isFull || save.isPending || move.isPending;
  const cannotMove = editing !== undefined || save.isPending || remove.isPending || move.isPending;
  const moveLink = (next: ProjectLink[], moved: ProjectLink, below: string | null) => {
    if (cannotMove) return;
    const previous = orderBeforeLift.current ?? project.links;
    orderBeforeLift.current = undefined;
    move.reset();
    updateProjectLinks(queryClient, project, () => next, false);
    move.mutate({ id: moved.id, below, previous });
  };
  const cancelMove = () => {
    const previous = orderBeforeLift.current;
    orderBeforeLift.current = undefined;
    if (!previous) return;
    const unchanged = project.links.length === previous.length && project.links.every((link, index) => link.id === previous[index]?.id);
    if (!unchanged) updateProjectLinks(queryClient, project, () => previous, false);
  };
  const action = canChange && (
    <>
      <Tooltip text={LIMIT_NOTE} isNeeded={() => isFull}>
        <button ref={addRef} type="button" aria-disabled={cannotAdd} aria-describedby={isFull ? limitId : undefined} onClick={() => { if (!cannotAdd) openEditor(); }} className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold outline-primary focus-visible:outline-2 ${cannotAdd ? 'text-disabled' : 'hover:bg-plain-button-hovered'}`}><Icon name="plus" />Add link</button>
      </Tooltip>
      {isFull && <span id={limitId} className="sr-only">{LIMIT_NOTE}</span>}
    </>
  );

  const editedLink = editing?.link;
  const missingLink = editedLink && !project.links.some(({ id }) => id === editedLink.id) ? editedLink : undefined;
  const rows = canChange && missingLink ? [...project.links, missingLink] : project.links;
  const isAdding = canChange && editing !== undefined && !editedLink;
  return (
    <PageSection title="Links" titleRef={headingRef} description="They show in the project menu for everyone." action={action} contents="rows">
      {rows.length === 0 && !isAdding ? (
        <p className="py-2 text-muted">{canChange ? 'No links yet. Add a design file, a repository or any other page.' : 'No links yet.'}</p>
      ) : (
        <DragSortList
          items={project.links}
          labelOf={labelOfLink}
          kind="link"
          onMove={moveLink}
          onDragStart={() => {
            orderBeforeLift.current = project.links;
          }}
          onDragCancel={cancelMove}
        >
          {() => (
            <ul className="grid gap-0.5">
              {rows.map((link) => {
                if (canChange && editedLink?.id === link.id) {
                  return <li key={link.id} ref={editorRef} className="py-2"><LinkForm link={editedLink} isMissing={missingLink !== undefined} save={save} onClose={closeEditor} /></li>;
                }
                const content = (
                  <>
                    <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 outline-primary hover:bg-plain-button-hovered focus-visible:outline-2"><LinkLabel link={link} /></a>
                    {canChange && (
                      <DropdownMenu.Root modal={false}>
                        <DropdownMenu.Trigger ref={(button) => { if (button) actions.current.set(link.id, button); else actions.current.delete(link.id); }} aria-label={`Actions for ${labelOfLink(link)}`} className="grid size-8 shrink-0 place-items-center rounded-full text-muted outline-primary hover:bg-plain-button-hovered focus-visible:outline-2 data-[state=open]:bg-plain-button-hovered"><Icon name="more" /></DropdownMenu.Trigger>
                        <DropdownMenu.Content align="end" alignOffset={4} className="z-10 grid w-44 gap-0.5 rounded-3xl border border-menu-line bg-menu p-2 shadow-menu outline-none">
                          <DropdownMenu.Item disabled={save.isPending || move.isPending} className={ITEM_LOOK} onSelect={() => { openEditor(link); }}>Change</DropdownMenu.Item>
                          <DropdownMenu.Item disabled={remove.isPending || move.isPending} className={ITEM_LOOK} onSelect={() => { if (!remove.isPending && !move.isPending) remove.mutate(link.id); }}>{remove.isPending && remove.variables === link.id ? 'Removing…' : 'Remove'}</DropdownMenu.Item>
                        </DropdownMenu.Content>
                      </DropdownMenu.Root>
                    )}
                  </>
                );
                if (!canChange) return <li key={link.id} className="flex h-11 items-center gap-2">{content}</li>;
                return (
                  <DragSortItem key={link.id} id={link.id} disabled={cannotMove}>
                    {({ setNodeRef, style, isDragging, handle }) => (
                      <li ref={setNodeRef} style={style} className={`flex h-11 items-center gap-2 ${isDragging ? 'relative z-10 rounded-2xl bg-card shadow-menu' : ''}`}>
                        <DragSortHandle {...handle} label={labelOfLink(link)} disabled={cannotMove} />
                        {content}
                      </li>
                    )}
                  </DragSortItem>
                );
              })}
              {isAdding && <li ref={editorRef} className="py-2"><LinkForm isFull={isFull} save={save} onClose={closeEditor} /></li>}
            </ul>
          )}
        </DragSortList>
      )}
      {move.error && <div className="mt-3"><Notice kind="error" message={move.error.message} /></div>}
      {remove.error && <div className="mt-3"><Notice kind="error" message={remove.error.message} /></div>}
    </PageSection>
  );
}

function LinkForm({ link, isMissing = false, isFull = false, save, onClose }: {
  link?: ProjectLink;
  isMissing?: boolean;
  isFull?: boolean;
  save: UseMutationResult<void, Error, LinkChange>;
  onClose: () => void;
}) {
  const [url, setUrl] = useState(link?.url ?? '');
  const [name, setName] = useState(link?.name ?? '');
  const [errors, setErrors] = useState<{ url?: string; name?: string }>({});
  const problem = save.error?.message ?? (isMissing ? LINK_GONE : isFull ? LIMIT_NOTE : undefined);
  const cannotSave = save.isPending || isMissing || isFull;

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (cannotSave) return;
    const found = findLinkErrors({ url, name });
    save.reset();
    flushSync(() => { setErrors(found); });
    const [firstWrong] = Object.keys(found);
    if (firstWrong) {
      (event.currentTarget.elements.namedItem(firstWrong) as HTMLElement).focus();
    } else if (link) {
      const changedUrl = url.trim() !== link.url;
      const changedName = name.trim() !== (link.name ?? '');
      if (changedUrl || changedName) {
        save.mutate({ id: link.id, ...(changedUrl && { url: url.trim() }), ...(changedName && { name: name.trim() }) });
      } else onClose();
    } else save.mutate({ url: url.trim(), ...(name.trim() && { name: name.trim() }) });
  };

  return (
    <form noValidate onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape' && !save.isPending) { e.stopPropagation(); onClose(); } }} className="grid gap-4 rounded-2xl border border-line bg-card p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="Address" name="url" autoFocus autoComplete="off" value={url} readOnly={save.isPending} error={errors.url} onChange={({ target }) => { setUrl(target.value); setErrors((c) => ({ ...c, url: undefined })); if (save.isError && !isMissing) save.reset(); }} />
        <TextField label="Name (optional)" name="name" autoComplete="off" value={name} readOnly={save.isPending} error={errors.name} onChange={({ target }) => { setName(target.value); setErrors((c) => ({ ...c, name: undefined })); if (save.isError && !isMissing) save.reset(); }} />
      </div>
      {problem && <Notice kind="error" message={problem} />}
      <div className="flex justify-end gap-2">
        <Button look="secondary" isBusy={save.isPending} onClick={() => { if (!save.isPending) onClose(); }}>Cancel</Button>
        <Button type="submit" look="main" isBusy={cannotSave}>{save.isPending ? (link ? 'Saving…' : 'Adding…') : link ? 'Save' : 'Add link'}</Button>
      </div>
    </form>
  );
}

function findLinkErrors({ url, name }: { url: string; name: string }): { url?: string; name?: string } {
  const errors: { url?: string; name?: string } = {};
  const trimmedUrl = url.trim();
  if (!trimmedUrl) errors.url = 'Enter a web address.';
  else if (normalizeProjectLinkUrl(trimmedUrl) === null) {
    const withScheme = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;
    const authority = withScheme.slice(withScheme.indexOf('://') + 3).split(/[/?#]/, 1)[0] ?? '';
    if (withScheme.length > PROJECT_LINK_LIMITS.url.max) errors.url = `Use up to ${PROJECT_LINK_LIMITS.url.max.toString()} characters.`;
    else if (authority.includes('@')) errors.url = 'Remove the username or password from the address.';
    else errors.url = 'Enter a web address, such as example.com.';
  }
  if (!projectLinkDetails.shape.name.safeParse(name).success) errors.name = `Use up to ${PROJECT_LINK_LIMITS.name.max.toString()} characters, on one line.`;
  return errors;
}
