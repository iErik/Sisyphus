import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import '../../testing/dialogs.ts';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, mockFetch, openApp, project, readQuery, server } from '../../testing/open-app.tsx';
import type { ProjectLink, ProjectSettings } from '../../utils/projects.ts';

const fetchMock = mockFetch();
const PREFIX = 'Issue prefix';
const DESCRIPTION = 'Description (optional)';
const SAVE = 'Save changes';
const ARCHIVED_AT = '2027-01-31T12:00:00.000Z';
const ARCHIVED = 'This project is archived.';
const LOCKED = 'The prefix can’t change, because this project already has issues that use it.';
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });

type Answer = object | Promise<object> | 'lost';

/** Opens the settings of Boulder. The server refuses changes with these answers first, then saves them. It never answers the `failing` query. */
async function openSettings({
  hasIssues = false,
  description = null as string | null,
  archivedAt = null as string | null,
  links = [] as ProjectLink[],
  refusals = [] as Answer[],
  failing = '',
  path = '/projects/BLDR/settings',
} = {}) {
  const stored: ProjectSettings = { ...project('Boulder', 'BLDR'), description, hasIssues, archivedAt, links: [...links] };
  const sent: object[] = [];
  let nextLink = 1;
  fetchMock.mockImplementation(async (_, init) => {
    const { name, variables } = readQuery(init);
    if (name === failing) throw new TypeError('Failed to fetch');
    const projects = [stored, project('Homelab', 'LAB')];
    if (name === 'Projects') return Response.json({ data: { projects } });
    if (name === 'AddProjectLink' || name === 'ChangeProjectLink' || name === 'RemoveProjectLink' || name === 'MoveProjectLink') {
      sent.push({ mutation: name, ...variables });
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      if (name === 'MoveProjectLink') {
        const { id, below } = variables as { id: string; below?: string | null };
        const moved = stored.links.find((one) => one.id === id);
        if (!moved) return Response.json(refusal('NOT_FOUND', 'This link is no longer there.'));
        const rest = stored.links.filter((one) => one.id !== id);
        if (below == null) rest.unshift(moved);
        else {
          const at = rest.findIndex((one) => one.id === below);
          if (at < 0) return Response.json(refusal('PLACE_GONE', 'The link to land under is no longer there.'));
          rest.splice(at + 1, 0, moved);
        }
        stored.links = rest;
        return Response.json({ data: { moveProjectLink: { id } } });
      }
      const { id, url, name: linkName } = variables as { id?: string; url?: string; name?: string | null };
      const normalize = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
      if (name === 'AddProjectLink') {
        const added: ProjectLink = { id: `link-${(nextLink++).toString()}`, url: normalize(url ?? ''), name: linkName || null };
        stored.links = [...stored.links, added];
        return Response.json({ data: { addProjectLink: added } });
      }
      const existing = stored.links.find((one) => one.id === id);
      if (!existing) return Response.json(refusal('NOT_FOUND', 'This link is no longer there.'));
      if (name === 'ChangeProjectLink') {
        const updated: ProjectLink = { ...existing, ...(url !== undefined && { url: normalize(url) }), ...(linkName !== undefined && { name: linkName || null }) };
        stored.links = stored.links.map((one) => (one.id === id ? updated : one));
        return Response.json({ data: { changeProjectLink: updated } });
      }
      stored.links = stored.links.filter((one) => one.id !== id);
      return Response.json({ data: { removeProjectLink: { id } } });
    }
    if (name === 'ArchiveProject' || name === 'RestoreProject') {
      sent.push({ name, ...variables });
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      stored.archivedAt = name === 'ArchiveProject' ? ARCHIVED_AT : null;
      return Response.json({ data: { project: stored } });
    }
    if (name === 'ChangeProject') {
      sent.push(variables);
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      const { prefix = stored.prefix, ...others } = variables as Partial<ProjectSettings>;
      Object.assign(stored, others, { prefix: prefix.toUpperCase() });
      stored.description ||= null;
      return Response.json({ data: { changeProject: stored } });
    }
    const found = projects.find(({ prefix }) => prefix === (variables as { prefix: string }).prefix);
    return Response.json(found ? { data: { project: found } } : refusal('NOT_FOUND', 'No such project.'));
  });
  openApp(path);
  await screen.findByLabelText('Name');
  return { sent, stored };
}
const saveButton = () => screen.getByRole('button', { name: SAVE });
const icon = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

test('opens from the project menu, and shows the project', async () => {
  // jsdom doesn't have it.
  Element.prototype.scrollIntoView = () => undefined;
  await openSettings();
  fireEvent.click(screen.getByRole('button', { name: 'Boulder, project menu' }));
  const option = await screen.findByRole<HTMLAnchorElement>('option', { name: /^Project settings/ });
  expect(option.pathname).toBe('/projects/BLDR/settings');
  expect([field('Name').value, field(PREFIX).value, icon('Blue').checked]).toEqual(['Boulder', 'BLDR', true]);
  expect(noteOf(PREFIX)).toBe('Issues get IDs such as BLDR-12. You can change this while the project has no issues.');
  expect(saveButton().ariaDisabled).toBe('true');
});

test('saves only what changed, and shows it in the project menu', async () => {
  const { sent } = await openSettings();
  sendForm({}, SAVE);
  fireEvent.click(icon('Pink'));
  sendForm({ Name: ' Rolling stone ' }, SAVE);
  await screen.findByText('Saved');
  const color = 'PINK';
  expect(sent).toEqual([{ id: 'BLDR', name: 'Rolling stone', color }]);
  screen.getByRole('button', { name: 'Rolling stone, project menu' });
  expect(field('Name').value).toBe('Rolling stone');
  fireEvent.click(icon('Gray'));
  expect(screen.queryByText('Saved')).toBeNull();
});

test('changes and empties the description, and refuses one that is too long', async () => {
  const { sent } = await openSettings({ description: 'Uphill.' });
  expect(field(DESCRIPTION).value).toBe('Uphill.');
  const long = 'a'.repeat(1001);
  sendForm({ [DESCRIPTION]: long }, SAVE);
  expect(noteOf(DESCRIPTION)).toBe('Use up to 1000 characters.');
  expect([document.activeElement, field(DESCRIPTION).value]).toEqual([field(DESCRIPTION), long]);
  expect(sent).toEqual([]);
  sendForm({ Name: 'Stone', [DESCRIPTION]: ' Up,\nagain ' }, SAVE);
  await screen.findByText('Saved');
  expect([noteOf(DESCRIPTION), field(DESCRIPTION).value]).toEqual([undefined, 'Up,\nagain']);
  sendForm({ [DESCRIPTION]: ' ' }, SAVE);
  await waitFor(() => {
    expect(field(DESCRIPTION).value).toBe('');
  });
  expect(sent).toEqual([{ id: 'BLDR', name: 'Stone', description: 'Up,\nagain' }, { id: 'BLDR', description: '' }]);
});

test('moves to the new address after a new prefix, which replaces the old one', async () => {
  const { sent } = await openSettings({ path: '/projects/bldr/settings' });
  const steps = window.history.length;
  sendForm({ [PREFIX]: ' roll ' }, SAVE);
  await waitFor(() => {
    expect(window.location.pathname).toBe('/projects/ROLL/settings');
  });
  await screen.findByText('Saved');
  expect(field(PREFIX).value).toBe('ROLL');
  expect(sent).toEqual([{ id: 'BLDR', prefix: 'roll' }]);
  expect(window.history.length).toBe(steps);
  expect(screen.queryByText('Page not found')).toBeNull();
  // The old address no longer shows anything of the project.
  window.history.pushState(null, '', '/projects/BLDR');
  window.dispatchEvent(new PopStateEvent('popstate'));
  await screen.findByRole('heading', { name: 'Page not found' });
  expect(screen.queryByRole('button', { name: 'Boulder, project menu' })).toBeNull();
});

test('stays in another project that someone opened while the prefix was saved', async () => {
  const waiting = Promise.withResolvers<object>();
  const { stored } = await openSettings({ refusals: [waiting.promise] });
  sendForm({ [PREFIX]: 'ROLL' }, SAVE);
  fireEvent.click(screen.getByRole('button', { name: 'Boulder, project menu' }));
  fireEvent.click(await screen.findByRole('option', { name: /^Homelab/ }));
  const menu = await screen.findByRole('button', { name: 'Homelab, project menu' });
  stored.prefix = 'ROLL';
  waiting.resolve({ data: { changeProject: stored } });
  fireEvent.click(menu);
  await waitFor(() => {
    expect(screen.getByRole<HTMLAnchorElement>('option', { name: /^Boulder/ }).pathname).toBe('/projects/ROLL');
  });
  expect(window.location.pathname).toBe('/projects/LAB');
});

test('says next to each field what is wrong with it, keeps the texts, and sends nothing', async () => {
  const { sent } = await openSettings();
  sendForm({ Name: ' ', [PREFIX]: 'B' }, SAVE);
  expect(noteOf('Name')).toBe('Enter a name for the project.');
  expect(noteOf(PREFIX)).toBe('Use 2 to 6 letters or numbers, starting with a letter.');
  expect(document.activeElement).toBe(field('Name'));
  fireEvent.change(field('Name'), { target: { value: 'Boulder' } });
  expect(noteOf('Name')).toBeUndefined();
  sendForm({}, SAVE);
  expect(document.activeElement).toBe(field(PREFIX));
  expect(sent).toEqual([]);
});

test('says next to the prefix that it is taken, until it changes', async () => {
  const taken = 'Homelab uses this prefix. Choose another one.';
  const { sent } = await openSettings({ refusals: [refusal('PREFIX_IN_USE', taken)] });
  sendForm({ Name: 'Stone', [PREFIX]: 'LAB' }, SAVE);
  await screen.findByText(taken);
  expect(noteOf(PREFIX)).toBe(taken);
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(field('Name'), { target: { value: 'Rock' } });
  expect(noteOf(PREFIX)).toBe(taken);
  sendForm({ [PREFIX]: 'ROCK' }, SAVE);
  await screen.findByText('Saved');
  expect(sent.at(-1)).toEqual({ id: 'BLDR', name: 'Rock', prefix: 'ROCK' });
});

test('locks the prefix of a project with issues, and says why', async () => {
  const { sent } = await openSettings({ hasIssues: true });
  expect(field(PREFIX).readOnly).toBe(true);
  expect(noteOf(PREFIX)).toBe(LOCKED);
  sendForm({ Name: 'Stone' }, SAVE);
  await screen.findByText('Saved');
  expect(sent).toEqual([{ id: 'BLDR', name: 'Stone' }]);
});

test('locks the prefix when an issue appeared meanwhile, and keeps the new name', async () => {
  const { stored } = await openSettings({ refusals: [refusal('PREFIX_LOCKED', 'It has issues.')] });
  stored.hasIssues = true;
  sendForm({ Name: 'Stone', [PREFIX]: 'STONE' }, SAVE);
  await screen.findByText(LOCKED);
  expect([field('Name').value, field(PREFIX).value, field(PREFIX).readOnly]).toEqual(['Stone', 'BLDR', true]);
  expect(screen.queryByRole('alert')).toBeNull();
  sendForm({}, SAVE);
  await screen.findByText('Saved');
});

test('keeps what was typed when the server is unreachable, and can try again', async () => {
  const { sent } = await openSettings({ refusals: ['lost'] });
  sendForm({ Name: 'Stone', [PREFIX]: 'STONE' }, SAVE);
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect([field('Name').value, field(PREFIX).value]).toEqual(['Stone', 'STONE']);
  sendForm({}, SAVE);
  await screen.findByText('Saved');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(sent).toHaveLength(2);
});

test('saves once, however often someone presses, and keeps what is typed meanwhile', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent, stored } = await openSettings({ refusals: [waiting.promise] });
  sendForm({ Name: 'Stone' }, SAVE);
  fireEvent.click(await screen.findByRole('button', { name: 'Saving…' }));
  fireEvent.change(field('Name'), { target: { value: 'Stones' } });
  stored.name = 'Stone';
  waiting.resolve({ data: { changeProject: stored } });
  await screen.findByRole('button', { name: 'Stone, project menu' });
  await screen.findByRole('button', { name: SAVE });
  expect(field('Name').value).toBe('Stones');
  expect(sent).toHaveLength(1);
});

test('shows members everything, but lets them change nothing', async () => {
  server.account = { ...ADA, role: 'member' };
  await openSettings({ description: 'Uphill.' });
  expect([field('Description').value, field('Description').readOnly]).toEqual(['Uphill.', true]);
  screen.getByText('Only admins can change project settings.');
  expect([field('Name').readOnly, field(PREFIX).readOnly]).toEqual([true, true]);
  screen.getByText('Blue');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Archive project' })).toBeNull();
  expect(screen.queryByText(ARCHIVED)).toBeNull();
});

test('finds no page for a project that doesn’t exist', async () => {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(refusal('NOT_FOUND', 'No such project.'))));
  openApp('/projects/NONE/settings');
  await screen.findByRole('heading', { name: 'Page not found' });
});

test('says why saving failed, also when someone typed meanwhile', async () => {
  const waiting = Promise.withResolvers<object>();
  await openSettings({ refusals: [waiting.promise] });
  sendForm({ [PREFIX]: 'LAB' }, SAVE);
  await screen.findByRole('button', { name: 'Saving…' });
  fireEvent.change(field('Name'), { target: { value: 'Stone' } });
  const taken = 'Homelab uses this prefix. Choose another one.';
  waiting.resolve(refusal('PREFIX_IN_USE', taken));
  await screen.findByText(taken);
});

test('forgets the refused prefix once the project has no issues again', async () => {
  const { stored } = await openSettings({ refusals: [refusal('PREFIX_LOCKED', 'It has issues.')] });
  stored.hasIssues = true;
  sendForm({ Name: 'Stone', [PREFIX]: 'STONE' }, SAVE);
  await screen.findByText(LOCKED);
  stored.hasIssues = false;
  window.dispatchEvent(new Event('visibilitychange'));
  await waitFor(() => {
    expect(field(PREFIX).readOnly).toBe(false);
  });
  expect([field('Name').value, field(PREFIX).value]).toEqual(['Stone', 'BLDR']);
  expect(screen.queryByText('It has issues.')).toBeNull();
});

test('asks nothing about a prefix that no project can have', async () => {
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  openApp('/projects/not-a-prefix/settings');
  await screen.findByRole('heading', { name: 'Page not found' });
  expect(fetchMock).not.toHaveBeenCalled();
});

const press = (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const confirm = () => {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Archive project' }));
};

test('archives a project after a confirmation, and restores it without one', async () => {
  const { sent } = await openSettings();
  press('Archive project');
  screen.getByRole('dialog', { name: 'Archive Boulder?' });
  press('Cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(sent).toEqual([]);
  press('Archive project');
  confirm();
  const message = await screen.findByText(ARCHIVED);
  expect(document.activeElement).toBe(message.parentElement);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Archive project' })).toBeNull();
  expect([field('Name').readOnly, field(PREFIX).readOnly]).toEqual([true, true]);
  expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
  press('Boulder, project menu');
  await screen.findByRole('option', { name: /^Homelab/ });
  expect(screen.queryByRole('option', { name: /^Boulder/ })).toBeNull();
  press('Boulder, project menu');

  press('Restore');
  await screen.findByRole('button', { name: SAVE });
  expect(screen.queryByText(ARCHIVED)).toBeNull();
  press('Boulder, project menu');
  await screen.findByRole('option', { name: /^Boulder/ });
  expect(sent).toEqual([{ name: 'ArchiveProject', id: 'BLDR' }, { name: 'RestoreProject', id: 'BLDR' }]);
});

test('changes the project menu at once, without waiting for the list', async () => {
  await openSettings();
  press('Boulder, project menu');
  await screen.findByRole('option', { name: /^Boulder/ });
  press('Boulder, project menu');
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) =>
    readQuery(init).name === 'Projects' ? new Promise(() => undefined) : (answer?.(url, init) ?? Promise.reject(new Error())),
  );
  press('Archive project');
  confirm();
  await screen.findByText(ARCHIVED);
  press('Boulder, project menu');
  screen.getByRole('option', { name: /^Homelab/ });
  expect(screen.queryByRole('option', { name: /^Boulder/ })).toBeNull();
  press('Boulder, project menu');
  press('Restore');
  await screen.findByRole('button', { name: SAVE });
  press('Boulder, project menu');
  screen.getByRole('option', { name: /^Boulder/ });
});

test('says why archiving failed, stays open meanwhile, and archives once', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent } = await openSettings({ refusals: ['lost', waiting.promise] });
  press('Archive project');
  confirm();
  const dialog = within(screen.getByRole('dialog'));
  expect((await dialog.findByRole('alert')).textContent).toContain('Can’t reach the server');
  confirm();
  fireEvent.click(await dialog.findByRole('button', { name: 'Archiving…' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
  waiting.resolve(refusal('NOT_ALLOWED', 'Only admins can do this.'));
  await dialog.findByText('Only admins can do this.');
  expect(sent).toHaveLength(2);
  expect(screen.queryByText(ARCHIVED)).toBeNull();
});

test('says why restoring failed, and can try again', async () => {
  const { sent } = await openSettings({ archivedAt: ARCHIVED_AT, refusals: ['lost'] });
  press('Restore');
  await screen.findByText(/^Can’t reach the server/);
  screen.getByText(ARCHIVED);
  press('Restore');
  await screen.findByRole('button', { name: SAVE });
  expect(sent).toHaveLength(2);
  expect(document.activeElement?.textContent).toBe('Project settings');
});

test('shows members that a project is archived, but no way to restore it', async () => {
  server.account = { ...ADA, role: 'member' };
  await openSettings({ archivedAt: ARCHIVED_AT });
  await screen.findByText(ARCHIVED);
  // It has none, and an empty field would say nothing.
  expect(screen.queryByLabelText('Description')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  expect(screen.queryByText('Only admins can change project settings.')).toBeNull();
  expect(field('Name').readOnly).toBe(true);
});

const goTo = (path: string) => {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
};

test('moves to the new address if someone else changed the prefix before the project was archived', async () => {
  const { stored } = await openSettings();
  stored.prefix = 'ROLL';
  press('Archive project');
  confirm();
  await screen.findByText(ARCHIVED);
  await waitFor(() => {
    expect(window.location.pathname).toBe('/projects/ROLL/settings');
  });
  await screen.findByRole('heading', { name: 'Project settings' });
  expect(screen.queryByText('Page not found')).toBeNull();
});

test('still says that a project is being restored after someone left and came back', async () => {
  const waiting = Promise.withResolvers<object>();
  await openSettings({ archivedAt: ARCHIVED_AT, refusals: [waiting.promise] });
  press('Restore');
  await screen.findByRole('button', { name: 'Restoring…' });
  goTo('/projects/LAB/settings');
  await screen.findByRole('button', { name: 'Homelab, project menu' });
  goTo('/projects/BLDR/settings');
  await screen.findByRole('button', { name: 'Restoring…' });
  waiting.resolve(refusal('NOT_ALLOWED', 'Only admins can do this.'));
  await screen.findByRole('button', { name: 'Restore' });
});

test('says nothing about an archived project that is no longer at this address', async () => {
  const { stored } = await openSettings({ archivedAt: ARCHIVED_AT });
  await screen.findByText(ARCHIVED);
  stored.prefix = 'ROLL';
  window.dispatchEvent(new Event('visibilitychange'));
  await screen.findByRole('heading', { name: 'Page not found' });
  await waitFor(() => {
    expect(screen.queryByText(ARCHIVED)).toBeNull();
  });
});

test('moves the focus to the message also when only the settings had loaded', async () => {
  await openSettings({ failing: 'Project' });
  press('Archive project');
  confirm();
  const message = await screen.findByText(ARCHIVED);
  expect(document.activeElement).toBe(message.parentElement);
});

const sendLinkForm = (values: Record<string, string>, button: string) => {
  for (const [label, value] of Object.entries(values)) fireEvent.change(field(label), { target: { value } });
  const form = field('Address').closest('form');
  if (!form) throw new Error('Expected a link form');
  fireEvent.click(within(form).getByRole('button', { name: button }));
};

const openLinkActions = (name: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' });
};

test('adds, changes and removes project links without Save changes', async () => {
  const { sent } = await openSettings();
  screen.getByText('No links yet. Add a design file, a repository or any other page.');
  press('Add link');
  sendLinkForm({ Address: 'github.com/example/sisyphus', 'Name (optional)': 'Repository' }, 'Add link');
  const link = await screen.findByRole<HTMLAnchorElement>('link', { name: /Repository/ });
  expect([link.href, link.target, link.rel]).toEqual(['https://github.com/example/sisyphus', '_blank', 'noopener noreferrer']);
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for Repository' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
  sendLinkForm({ Address: 'docs.example.com', 'Name (optional)': ' ' }, 'Save');
  expect((await screen.findByRole<HTMLAnchorElement>('link', { name: /docs\.example\.com/ })).href).toBe('https://docs.example.com/');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Actions for docs.example.com' }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  await screen.findByText('No links yet. Add a design file, a repository or any other page.');
  expect(sent.map((e) => (e as { mutation: string }).mutation)).toEqual(['AddProjectLink', 'ChangeProjectLink', 'RemoveProjectLink']);
});

test('shows link validation errors next to each field and keeps typed values when offline', async () => {
  const { sent } = await openSettings({ refusals: ['lost'] });
  press('Add link');
  sendLinkForm({ Address: 'wiki', 'Name (optional)': 'a'.repeat(101) }, 'Add link');
  expect([noteOf('Address'), noteOf('Name (optional)'), field('Address').value, document.activeElement]).toEqual([
    'Enter a web address, such as example.com.', 'Use up to 100 characters, on one line.', 'wiki', field('Address'),
  ]);
  sendLinkForm({ Address: 'https://user:pass@example.com', 'Name (optional)': 'Docs' }, 'Add link');
  expect(noteOf('Address')).toBe('Remove the username or password from the address.');
  expect(sent).toEqual([]);
  sendLinkForm({ Address: 'example.com', 'Name (optional)': 'Docs' }, 'Add link');
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect([field('Address').value, field('Name (optional)').value]).toEqual(['example.com', 'Docs']);
  sendLinkForm({}, 'Add link');
  await screen.findByRole('link', { name: /Docs/ });
});

const twentyLinks: ProjectLink[] = Array.from({ length: 20 }, (_, i) => ({ id: i.toString(), name: `Link ${i.toString()}`, url: 'https://example.com' }));

test('disables Add link at 20 links and keeps a failed edit when the link disappears', async () => {
  const { stored } = await openSettings({ links: twentyLinks });
  const addButton = screen.getByRole('button', { name: 'Add link' });
  expect([addButton.ariaDisabled, Boolean(addButton.getAttribute('aria-describedby'))]).toEqual(['true', true]);
  fireEvent.click(addButton);
  expect(screen.queryByLabelText('Address')).toBeNull();
  openLinkActions('Link 0');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
  stored.links = stored.links.slice(1);
  sendLinkForm({ Address: 'example.org', 'Name (optional)': 'Updated' }, 'Save');
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Add link' }).ariaDisabled).toBe('false');
    expect(screen.getByRole('button', { name: 'Save' }).ariaDisabled).toBe('true');
  });
  expect(screen.getByRole('alert').textContent).toContain('This link is no longer there.');
  expect([field('Address').value, field('Name (optional)').value]).toEqual(['example.org', 'Updated']);
  fireEvent.keyDown(field('Address'), { key: 'Escape' });
  expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Links' }));
});

test('changes only the edited fields and keeps the editor in place until the save answers', async () => {
  const waiting = Promise.withResolvers<object>();
  const docs = { id: '1', name: 'Docs', url: 'https://example.com' };
  const wiki = { id: '2', name: 'Wiki', url: 'https://example.org' };
  const { sent } = await openSettings({ links: [docs, wiki], refusals: [waiting.promise] });
  openLinkActions('Docs');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
  sendLinkForm({ 'Name (optional)': 'Updated' }, 'Save');
  await screen.findByRole('button', { name: 'Saving…' });
  expect([field('Address').readOnly, field('Name (optional)').readOnly]).toEqual([true, true]);
  expect(screen.getByRole('button', { name: 'Add link' }).ariaDisabled).toBe('true');
  press('Add link');
  openLinkActions('Wiki');
  expect(screen.getByRole('menuitem', { name: 'Change' }).getAttribute('aria-disabled')).toBe('true');
  expect(field('Name (optional)').value).toBe('Updated');
  expect(sent).toEqual([{ mutation: 'ChangeProjectLink', id: '1', name: 'Updated' }]);
  waiting.resolve(refusal('NOT_ALLOWED', 'This change was refused.'));
  await screen.findByText('This change was refused.');
  expect(field('Name (optional)').readOnly).toBe(false);
});

test('refreshes after hitting the limit and keeps the new link values', async () => {
  const { stored } = await openSettings({ links: twentyLinks.slice(1), refusals: [refusal('TOO_MANY_LINKS', 'Too many links.')] });
  const add = screen.getByRole('button', { name: 'Add link' });
  fireEvent.click(add);
  stored.links = twentyLinks;
  sendLinkForm({ Address: 'example.org' }, 'Add link');
  await screen.findByRole('link', { name: /Link 0/ });
  expect(add.ariaDisabled).toBe('true');
  expect(field('Address').value).toBe('example.org');
  expect(screen.getByRole('alert').textContent).toContain('Too many links.');
});

test('does not duplicate a new link already seen during a refresh', async () => {
  const waiting = Promise.withResolvers<object>();
  const { stored } = await openSettings({ refusals: [waiting.promise] });
  press('Add link');
  sendLinkForm({ Address: 'example.org' }, 'Add link');
  await screen.findByRole('button', { name: 'Adding…' });
  const link = { id: '1', name: 'New docs', url: 'https://example.org' };
  stored.links = [link];
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    focusManager.setFocused(undefined);
  });
  await screen.findByRole('link', { name: /New docs/ });
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
  waiting.resolve({ data: { addProjectLink: link } });
  await waitFor(() => { expect(screen.queryByLabelText('Address')).toBeNull(); });
  expect(screen.getAllByRole('link', { name: /New docs/ })).toHaveLength(1);
});

test('disables every Remove action while a removal is pending, even after opening an editor', async () => {
  const waiting = Promise.withResolvers<object>();
  const first = { id: '1', name: 'Docs', url: 'https://example.com' };
  const second = { id: '2', name: 'Wiki', url: 'https://example.org' };
  const { stored } = await openSettings({ links: [first, second], refusals: [waiting.promise] });
  openLinkActions('Docs');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Docs' }));
  });
  openLinkActions('Wiki');
  expect(screen.getByRole('menuitem', { name: 'Remove' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change' }));
  expect(document.activeElement).toBe(field('Address'));
  stored.links = [second];
  waiting.resolve({ data: { removeProjectLink: { id: '1' } } });
  await waitFor(() => { expect(screen.queryByRole('link', { name: /Docs/ })).toBeNull(); });
  expect(document.activeElement).toBe(field('Address'));
});

test('shows links read-only to members', async () => {
  server.account = { ...ADA, role: 'member' };
  await openSettings({ links: [{ id: '1', name: 'Design file', url: 'https://figma.com/file/1' }] });
  const link = screen.getByRole<HTMLAnchorElement>('link', { name: /Design file/ });
  expect([link.target, link.rel]).toEqual(['_blank', 'noopener noreferrer']);
  expect([screen.queryByRole('button', { name: 'Add link' }), screen.queryByRole('button', { name: /^Actions for/ }), screen.queryByRole('button', { name: /^Reorder/ })]).toEqual([null, null, null]);
});

test('shows reorder handles to admins, disabled while a link form is open', async () => {
  await openSettings({ links: [{ id: '1', name: 'Docs', url: 'https://example.com' }, { id: '2', name: 'Wiki', url: 'https://example.org' }] });
  const handle = screen.getByRole('button', { name: 'Reorder Docs' });
  expect(handle.getAttribute('aria-disabled')).toBe('false');
  press('Add link');
  expect(screen.getByRole('button', { name: 'Reorder Docs' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.keyDown(field('Address'), { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Reorder Docs' }).getAttribute('aria-disabled')).toBe('false');
});
