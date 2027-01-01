import { normalizeProjectLinkUrl, PROJECT_LINK_LIMITS, projectLinkDetails, projectLinkHost } from '@sisyphus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DropdownMenu } from 'radix-ui';
import { useId, useState, type SubmitEvent } from 'react';
import { flushSync } from 'react-dom';
import { graphql } from '../../../graphql/index.ts';
import { RequestError, useApi } from '../../../utils/api.ts';
import { PROJECTS_KEY, updateProjectLinks, type ProjectLink, type ProjectSettings } from '../../../utils/projects.ts';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';
import { Notice } from '../../Notice/Notice.tsx';
import { PageSection } from '../../PageSection/PageSection.tsx';
import { TextField } from '../../TextField/TextField.tsx';
import { Tooltip } from '../../Tooltip/Tooltip.tsx';

const AddProjectLink = graphql(`mutation AddProjectLink($projectId: ID!, $url: String!, $name: String) { addProjectLink(projectId: $projectId, url: $url, name: $name) { id name url } }`);
const ChangeProjectLink = graphql(`mutation ChangeProjectLink($id: ID!, $url: String, $name: String) { changeProjectLink(id: $id, url: $url, name: $name) { id name url } }`);
const RemoveProjectLink = graphql(`mutation RemoveProjectLink($id: ID!) { removeProjectLink(id: $id) { id } }`);

const ITEM_LOOK = 'rounded-2xl px-3.5 py-2.75 outline-none data-highlighted:bg-menu-highlight';
const LIMIT_NOTE = `A project can have at most ${PROJECT_LINK_LIMITS.perProject.toString()} links.`;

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

/** The links of a project, shown in its menu. Each change saves on its own, without "Save changes". */
export function LinksSection({ project, canChange }: { project: ProjectSettings; canChange: boolean }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const limitId = useId();
  const [editing, setEditing] = useState<{ kind: 'new' } | { kind: 'link'; id: string }>();
  const isFull = project.links.length >= PROJECT_LINK_LIMITS.perProject;
  const reloadIfGone = (error: Error) => {
    if (error instanceof RequestError && error.code === 'NOT_FOUND') void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
  };

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await api.query(RemoveProjectLink, { id });
      updateProjectLinks(queryClient, project, (links) => links.filter((link) => link.id !== id));
    },
    onError: reloadIfGone,
  });

  const action = canChange && (
    <>
      <Tooltip text={LIMIT_NOTE} isNeeded={() => isFull}>
        <button type="button" aria-disabled={isFull} aria-describedby={isFull ? limitId : undefined} onClick={() => { if (!isFull) { remove.reset(); setEditing({ kind: 'new' }); } }} className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold outline-primary focus-visible:outline-2 ${isFull ? 'text-disabled' : 'hover:bg-plain-button-hovered'}`}><Icon name="plus" />Add link</button>
      </Tooltip>
      {isFull && <span id={limitId} className="sr-only">{LIMIT_NOTE}</span>}
    </>
  );

  const isAdding = editing?.kind === 'new';
  return (
    <PageSection title="Links" description="They show in the project menu for everyone." action={action} contents="rows">
      {project.links.length === 0 && !isAdding ? (
        <p className="py-2 text-muted">{canChange ? 'No links yet. Add a design file, a repository or any other page.' : 'No links yet.'}</p>
      ) : (
        <ul className="grid gap-0.5">
          {project.links.map((link) =>
            canChange && editing?.kind === 'link' && editing.id === link.id ? (
              <li key={link.id} className="py-2"><LinkForm project={project} link={link} onClose={() => { setEditing(undefined); }} /></li>
            ) : (
              <li key={link.id} className="flex h-11 items-center gap-2">
                <a href={link.url} target="_blank" rel="noopener noreferrer" className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 outline-primary hover:bg-plain-button-hovered focus-visible:outline-2"><LinkLabel link={link} /></a>
                {canChange && (
                  <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger aria-label={`Actions for ${link.name ?? projectLinkHost(link.url)}`} className="grid size-8 shrink-0 place-items-center rounded-full text-muted outline-primary hover:bg-plain-button-hovered focus-visible:outline-2 data-[state=open]:bg-plain-button-hovered"><Icon name="more" /></DropdownMenu.Trigger>
                    <DropdownMenu.Content align="end" alignOffset={4} className="z-10 grid w-44 gap-0.5 rounded-3xl border border-menu-line bg-menu p-2 shadow-menu outline-none">
                      <DropdownMenu.Item className={ITEM_LOOK} onSelect={() => { remove.reset(); setEditing({ kind: 'link', id: link.id }); }}>Change</DropdownMenu.Item>
                      <DropdownMenu.Item disabled={remove.isPending && remove.variables === link.id} className={ITEM_LOOK} onSelect={() => { if (!remove.isPending) remove.mutate(link.id); }}>{remove.isPending && remove.variables === link.id ? 'Removing…' : 'Remove'}</DropdownMenu.Item>
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                )}
              </li>
            ),
          )}
          {canChange && isAdding && <li className="py-2"><LinkForm project={project} onClose={() => { setEditing(undefined); }} /></li>}
        </ul>
      )}
      {remove.error && <div className="mt-3"><Notice kind="error" message={remove.error.message} /></div>}
    </PageSection>
  );
}

function LinkForm({ project, link, onClose }: { project: ProjectSettings; link?: ProjectLink; onClose: () => void }) {
  const api = useApi();
  const queryClient = useQueryClient();
  const [url, setUrl] = useState(link?.url ?? '');
  const [name, setName] = useState(link?.name ?? '');
  const [errors, setErrors] = useState<{ url?: string; name?: string }>({});

  const save = useMutation({
    mutationFn: async (details: { url: string; name: string }) => {
      if (link) {
        const { changeProjectLink } = await api.query(ChangeProjectLink, { id: link.id, ...details });
        updateProjectLinks(queryClient, project, (links) => links.map((one) => (one.id === changeProjectLink.id ? changeProjectLink : one)));
      } else {
        const { addProjectLink } = await api.query(AddProjectLink, { projectId: project.id, url: details.url, name: details.name || undefined });
        updateProjectLinks(queryClient, project, (links) => [...links, addProjectLink]);
      }
      onClose();
    },
    onError: (error) => {
      if (error instanceof RequestError && error.code === 'NOT_FOUND') void queryClient.invalidateQueries({ queryKey: PROJECTS_KEY });
    },
  });

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (save.isPending) return;
    const found = findLinkErrors({ url, name });
    save.reset();
    flushSync(() => { setErrors(found); });
    const [firstWrong] = Object.keys(found);
    if (firstWrong) (event.currentTarget.elements.namedItem(firstWrong) as HTMLElement).focus();
    else save.mutate({ url: url.trim(), name: name.trim() });
  };

  return (
    <form noValidate onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape' && !save.isPending) { e.stopPropagation(); onClose(); } }} className="grid gap-4 rounded-2xl border border-line bg-card p-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="Address" name="url" autoFocus autoComplete="off" value={url} error={errors.url} onChange={({ target }) => { setUrl(target.value); setErrors((c) => ({ ...c, url: undefined })); if (save.isError) save.reset(); }} />
        <TextField label="Name (optional)" name="name" autoComplete="off" value={name} error={errors.name} onChange={({ target }) => { setName(target.value); setErrors((c) => ({ ...c, name: undefined })); if (save.isError) save.reset(); }} />
      </div>
      {save.error && <Notice kind="error" message={save.error.message} />}
      <div className="flex justify-end gap-2">
        <Button look="secondary" isBusy={save.isPending} onClick={() => { if (!save.isPending) onClose(); }}>Cancel</Button>
        <Button type="submit" look="main" isBusy={save.isPending}>{save.isPending ? (link ? 'Saving…' : 'Adding…') : link ? 'Save' : 'Add link'}</Button>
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
