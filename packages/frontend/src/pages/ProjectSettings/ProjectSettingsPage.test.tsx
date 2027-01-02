import { focusManager, QueryClient } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { expect, test } from 'vitest';
import { pressEscape } from '../../testing/dialogs.ts';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { issues as listedIssues } from '../../testing/issues.ts';
import { ADA, mockFetch, openApp, project, readQuery, server } from '../../testing/open-app.tsx';
import type { ProjectIssuesQuery } from '../../graphql/graphql.ts';
import { PROJECTS_KEY, type ProjectLink, type ProjectSettings } from '../../utils/projects.ts';
import { deleteStatusInCache, type Status } from '../../utils/statuses.ts';

const fetchMock = mockFetch();
const PREFIX = 'Issue prefix';
const DESCRIPTION = 'Description (optional)';
const SAVE = 'Save changes';
const ARCHIVED_AT = '2027-01-31T12:00:00.000Z';
const ARCHIVED = 'This project is archived.';
const LOCKED = 'The prefix can’t change, because this project already has issues that use it.';
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });
const DEFAULT_STATUS_COLORS = { NOT_STARTED: 'GRAY', ACTIVE: 'YELLOW', DONE: 'GREEN', CANCELED: 'RED' } as const;

const makeStatus = (id: string, name: string, category: Status['category'], color: Status['color'], issueCount: number, isBacklog = false): Status => ({ id, name, category, color, isBacklog, issueCount });

function defaultStatuses(): Status[] {
  return [
    makeStatus('backlog', 'Backlog', 'NOT_STARTED', 'GRAY', 3, true),
    makeStatus('todo', 'To do', 'NOT_STARTED', 'BLUE', 3),
    makeStatus('progress', 'In progress', 'ACTIVE', 'YELLOW', 2),
    makeStatus('review', 'In review', 'ACTIVE', 'PURPLE', 1),
    makeStatus('done', 'Done', 'DONE', 'GREEN', 4),
    makeStatus('canceled', 'Canceled', 'CANCELED', 'RED', 0),
  ];
}

function insertStatus(statuses: Status[], added: Status): Status[] {
  const order = ['NOT_STARTED', 'ACTIVE', 'DONE', 'CANCELED'] as const;
  const rank = order.indexOf(added.category);
  let at = -1;
  statuses.forEach((status, index) => {
    if (order.indexOf(status.category) <= rank) at = index;
  });
  return [...statuses.slice(0, at + 1), added, ...statuses.slice(at + 1)];
}

type Answer = object | Promise<object> | 'lost';

/** Opens the settings of Boulder. The server refuses changes with these answers first, then saves them. It never answers the `failing` query. */
async function openSettings({
  hasIssues = false,
  description = null as string | null,
  archivedAt = null as string | null,
  links = [] as ProjectLink[],
  statuses = defaultStatuses(),
  refusals = [] as Answer[],
  failing = '',
  path = '/projects/BLDR/settings',
} = {}) {
  const stored: ProjectSettings = {
    ...project('Boulder', 'BLDR'),
    description,
    hasIssues,
    archivedAt,
    statuses: [...statuses],
    links: [...links],
  };
  const sent: object[] = [];
  let nextLink = 1;
  let nextStatus = 1;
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
    if (name === 'DeleteStatus') {
      sent.push({ mutation: name, ...variables });
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      const { id: statusId, moveTo, expectedIssues } = variables as { id: string; moveTo?: string | null; expectedIssues?: number | null };
      const existing = stored.statuses.find((one) => one.id === statusId);
      if (!existing) return Response.json(refusal('NOT_FOUND', 'There is no such status.'));
      if (existing.isBacklog) return Response.json(refusal('BACKLOG_UNDELETABLE', 'Backlog can’t be deleted.'));
      const count = existing.issueCount;
      if ((count > 0 && moveTo == null && expectedIssues == null) || (expectedIssues != null && expectedIssues !== count)) {
        return Response.json(refusal('STATUS_ISSUES_CHANGED', `This status now has ${count.toString()} ${count === 1 ? 'issue' : 'issues'}. Nothing was deleted.`));
      }
      if (moveTo != null && !stored.statuses.some((one) => one.id === moveTo)) return Response.json(refusal('STATUS_UNKNOWN', 'There is no such status.'));
      stored.statuses = stored.statuses.filter((one) => one.id !== statusId).map((one) => (one.id === moveTo ? { ...one, issueCount: one.issueCount + count } : one));
      return Response.json({ data: { deleteStatus: existing } });
    }
    if (name === 'AddStatus' || name === 'ChangeStatus') {
      sent.push({ mutation: name, ...variables });
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      if (name === 'AddStatus') {
        const { category, name: statusName, color } = variables as {
          category: Status['category'];
          name: string;
          color?: Status['color'];
        };
        const added: Status = {
          id: `status-${(nextStatus++).toString()}`,
          name: statusName,
          category,
          color: color ?? DEFAULT_STATUS_COLORS[category],
          isBacklog: false,
          issueCount: 0,
        };
        stored.statuses = insertStatus(stored.statuses, added);
        return Response.json({ data: { addStatus: added } });
      }
      const { id: statusId, name: statusName, color } = variables as {
        id: string;
        name?: string | null;
        color?: Status['color'] | null;
      };
      const existing = stored.statuses.find((one) => one.id === statusId);
      if (!existing) return Response.json(refusal('NOT_FOUND', 'There is no such status.'));
      const updated: Status = {
        ...existing,
        ...(statusName !== undefined && statusName !== null && { name: statusName }),
        ...(color !== undefined && color !== null && { color }),
      };
      stored.statuses = stored.statuses.map((one) => (one.id === statusId ? updated : one));
      return Response.json({ data: { changeStatus: updated } });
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
  // Statuses are visible, without adding or the actions menu.
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['General', 'Links', 'Statuses']);
  screen.getByText('In progress', { selector: 'li span' });
  expect(screen.queryByRole('button', { name: 'Add status' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Actions for/ })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Reorder/ })).toBeNull();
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
  expect(screen.queryByRole('button', { name: 'Add status' })).toBeNull();
  expect(screen.queryByRole('button', { name: /^Reorder/ })).toBeNull();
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

const statusName = () => screen.getByLabelText<HTMLInputElement>('Status name');
const statusNote = () => document.getElementById(statusName().getAttribute('aria-describedby') ?? '')?.textContent;
const addStatusButton = (category: string) => {
  const heading = screen.getByRole('heading', { name: category });
  const group = heading.parentElement?.parentElement;
  if (!group) throw new Error(`No group for ${category}`);
  return within(group).getByRole<HTMLButtonElement>('button', { name: 'Add status' });
};
const statusGroup = (category: string) => {
  const group = screen.getByRole('heading', { name: category }).parentElement?.parentElement;
  if (!group) throw new Error(`No group for ${category}`);
  return group;
};
const statusRow = (name: string) => {
  const row = screen.getByText(name, { selector: 'li span' }).closest('li');
  if (!row) throw new Error(`No row for ${name}`);
  return row;
};
const openStatusActions = (name: string) => {
  fireEvent.keyDown(screen.getByRole('button', { name: `Actions for ${name}` }), { key: 'Enter' });
};
const submitStatusForm = () => {
  const form = statusName().closest('form');
  if (!form) throw new Error('Expected a status form');
  fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
};
const openStatusDelete = (name: string) => {
  openStatusActions(name);
  fireEvent.click(screen.getByRole('menuitem', { name: /^Delete/ }));
};
const deleteDialog = () => screen.getByRole('dialog');

test('shows statuses grouped by category, in the board’s order, with their counts', async () => {
  await openSettings();
  expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['General', 'Links', 'Statuses', 'Archive project']);
  expect(screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual([
    'Not started',
    'Active',
    'Done',
    'Canceled',
  ]);
  expect(statusRow('Backlog').textContent).toContain('Backlog3 issues');
  expect(statusRow('In review').textContent).toContain('In review1 issue');
  expect(statusRow('Canceled').textContent).toContain('Canceled0 issues');
  const active = within(statusGroup('Active')).getAllByRole('listitem');
  expect(active.map((row) => row.querySelector('span.min-w-0')?.textContent)).toEqual(['In progress', 'In review']);
});

test('shows reorder handles for admins except Backlog, disabled while a status form is open', async () => {
  await openSettings();
  const handle = screen.getByRole('button', { name: 'Reorder In progress' });
  expect(handle.getAttribute('aria-disabled')).toBe('false');
  expect(screen.queryByRole('button', { name: 'Reorder Backlog' })).toBeNull();
  fireEvent.click(addStatusButton('Active'));
  expect(screen.getByRole('button', { name: 'Reorder In progress' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.keyDown(statusName(), { key: 'Escape' });
  expect(screen.getByRole('button', { name: 'Reorder In progress' }).getAttribute('aria-disabled')).toBe('false');
});

test('starts a new status with its category’s default color, and Escape cancels it', async () => {
  const { sent } = await openSettings();
  for (const [category, color] of [['Not started', 'Gray'], ['Active', 'Yellow'], ['Done', 'Green'], ['Canceled', 'Red']] as const) {
    fireEvent.click(addStatusButton(category));
    expect(document.activeElement).toBe(statusName());
    screen.getByRole('button', { name: `Color: ${color}` });
    fireEvent.keyDown(statusName(), { key: 'Escape' });
    expect(screen.queryByLabelText('Status name')).toBeNull();
    expect(document.activeElement).toBe(addStatusButton(category));
  }
  expect(sent).toEqual([]);
});

test('adds a status last in its category, then restores the focus to Add status', async () => {
  const { sent } = await openSettings();
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: ' Testing ' } });
  submitStatusForm();
  await screen.findByText('Testing', { selector: 'li span' });
  const yellow: Status['color'] = 'YELLOW';
  expect(sent).toEqual([{ mutation: 'AddStatus', projectId: 'BLDR', category: 'ACTIVE', name: 'Testing', color: yellow }]);
  const rows = within(statusGroup('Active')).getAllByRole('listitem');
  expect(rows.at(-1)?.textContent).toContain('Testing0 issues');
  await waitFor(() => { expect(document.activeElement).toBe(addStatusButton('Active')); });
});

test('closes an open status form without saving when another opens', async () => {
  const { sent } = await openSettings();
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: 'Draft' } });
  fireEvent.click(addStatusButton('Done'));
  expect(screen.getAllByLabelText('Status name')).toHaveLength(1);
  expect(statusName().value).toBe('');
  fireEvent.change(statusName(), { target: { value: 'Shipped' } });
  fireEvent.keyDown(statusName(), { key: 'Escape' });
  expect(screen.queryByLabelText('Status name')).toBeNull();
  expect(document.activeElement).toBe(addStatusButton('Done'));
  expect(sent).toEqual([]);
});

test('renames a status from its menu without changing its color, and closes unchanged edits', async () => {
  const { sent } = await openSettings();
  openStatusActions('In progress');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  const input = statusName();
  expect([document.activeElement, input.value]).toEqual([input, 'In progress']);
  fireEvent.change(input, { target: { value: ' Doing ' } });
  submitStatusForm();
  await screen.findByText('Doing', { selector: 'li span' });
  expect(sent).toEqual([{ mutation: 'ChangeStatus', id: 'progress', name: 'Doing' }]);
  await waitFor(() => { expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Doing' })); });
  openStatusActions('Doing');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  submitStatusForm();
  expect(screen.queryByLabelText('Status name')).toBeNull();
  await waitFor(() => { expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Doing' })); });
  expect(sent).toHaveLength(1);
});

test('changes a status color with the arrow keys in the palette', async () => {
  const { sent } = await openSettings();
  openStatusActions('In progress');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Change color' }));
  const palette = screen.getByRole('radiogroup');
  const yellow = within(palette).getByRole('radio', { name: 'Yellow' });
  expect([document.activeElement, yellow.getAttribute('aria-checked')]).toEqual([yellow, 'true']);
  fireEvent.keyDown(yellow, { key: 'ArrowRight' });
  const orange = within(palette).getByRole('radio', { name: 'Orange' });
  expect([orange.getAttribute('aria-checked'), document.activeElement]).toEqual(['true', orange]);
  fireEvent.keyDown(orange, { key: 'Escape' });
  expect(screen.queryByRole('radiogroup')).toBeNull();
  screen.getByLabelText('Status name');
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Color: Orange' }));
  fireEvent.click(screen.getByRole('button', { name: 'Color: Orange' }));
  fireEvent.click(within(screen.getByRole('radiogroup')).getByRole('radio', { name: 'Purple' }));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Color: Purple' }));
  submitStatusForm();
  const purple: Status['color'] = 'PURPLE';
  await waitFor(() => { expect(sent).toEqual([{ mutation: 'ChangeStatus', id: 'progress', color: purple }]); });
  expect(statusRow('In progress').querySelector('.bg-tile-status-purple')).not.toBeNull();
});

test('refuses a bad or taken status name next to the field and keeps what was typed', async () => {
  const { sent } = await openSettings();
  const problem = 'The name must have 1 to 40 characters, on one line.';
  fireEvent.click(addStatusButton('Active'));
  submitStatusForm();
  expect([statusNote(), statusName().value, document.activeElement]).toEqual([problem, '', statusName()]);
  fireEvent.change(statusName(), { target: { value: 'a'.repeat(41) } });
  submitStatusForm();
  expect(statusNote()).toBe(problem);
  expect(statusName().value).toBe('a'.repeat(41));
  fireEvent.change(statusName(), { target: { value: 'in review' } });
  submitStatusForm();
  expect(statusNote()).toBe('This project already has a status named “In review”.');
  expect(statusName().value).toBe('in review');
  fireEvent.change(statusName(), { target: { value: ' Testing ' } });
  expect(statusNote()).toBeUndefined();
  submitStatusForm();
  await screen.findByText('Testing', { selector: 'li span' });
  expect(sent).toHaveLength(1);
  expect((sent[0] as { name: string }).name).toBe('Testing');
});

test('keeps the typed status name when the server is unreachable, and saves on retry', async () => {
  const { sent } = await openSettings({ refusals: ['lost'] });
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: 'Testing' } });
  submitStatusForm();
  await screen.findByText(/^Can’t reach the server/);
  expect([statusNote(), statusName().value]).toEqual(['Can’t reach the server. Check that it’s running, then try again.', 'Testing']);
  submitStatusForm();
  await screen.findByText('Testing', { selector: 'li span' });
  expect(sent).toHaveLength(2);
});

const thirtyStatuses = (): Status[] => [...defaultStatuses(), ...Array.from({ length: 24 }, (_, i) => makeStatus(`extra-${i.toString()}`, `Step ${i.toString()}`, 'ACTIVE', 'BLUE', 0))];

test('disables Add status at 30 statuses', async () => {
  await openSettings({ statuses: thirtyStatuses() });
  const buttons = screen.getAllByRole('button', { name: 'Add status' });
  expect(buttons).toHaveLength(4);
  for (const button of buttons) {
    expect([button.ariaDisabled, Boolean(button.getAttribute('aria-describedby'))]).toEqual(['true', true]);
  }
  const [first] = buttons;
  if (!first) throw new Error('Expected an Add status button');
  fireEvent.click(first);
  expect(screen.queryByLabelText('Status name')).toBeNull();
});

test('refreshes after hitting the limit of 30 statuses and keeps the typed name', async () => {
  const { stored } = await openSettings({ statuses: thirtyStatuses().slice(0, 29), refusals: [refusal('TOO_MANY_STATUSES', 'A project can have at most 30 statuses.')] });
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: 'One more' } });
  stored.statuses = thirtyStatuses();
  submitStatusForm();
  await waitFor(() => { expect(addStatusButton('Active').ariaDisabled).toBe('true'); });
  expect(screen.getByText('Step 23', { selector: 'li span' })).toBeTruthy();
  expect([statusNote(), statusName().value]).toEqual(['A project can have at most 30 statuses.', 'One more']);
});

test('sends only one status mutation when Save is pressed twice quickly', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent } = await openSettings({ refusals: [waiting.promise] });
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: 'Testing' } });
  const form = statusName().closest('form');
  if (!form) throw new Error('Expected a status form');
  act(() => { fireEvent.submit(form); fireEvent.submit(form); });
  await waitFor(() => { expect(sent).toHaveLength(1); });
  waiting.resolve(refusal('NOT_ALLOWED', 'Not allowed.'));
  await screen.findByText('Not allowed.');
});

test('disables status menu actions while a save is pending', async () => {
  const waiting = Promise.withResolvers<object>();
  await openSettings({ refusals: [waiting.promise] });
  fireEvent.click(addStatusButton('Active'));
  fireEvent.change(statusName(), { target: { value: 'Testing' } });
  submitStatusForm();
  await screen.findByRole('button', { name: 'Saving…' });
  openStatusActions('In progress');
  expect(screen.getByRole('menuitem', { name: 'Rename' }).getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('menuitem', { name: 'Change color' }).getAttribute('aria-disabled')).toBe('true');
  expect(screen.getByRole('menuitem', { name: /^Delete/ }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename' }));
  expect(screen.getAllByLabelText('Status name')).toHaveLength(1);
  expect(statusName().value).toBe('Testing');
  waiting.resolve(refusal('NOT_ALLOWED', 'Not allowed.'));
  await screen.findByText('Not allowed.');
});

test('keeps Backlog’s Delete disabled with its reason, and deletes an empty status after confirmation', async () => {
  const { sent } = await openSettings();
  openStatusActions('Backlog');
  const backlogDelete = screen.getByRole('menuitem', { name: /^Delete/ });
  expect(backlogDelete.getAttribute('aria-disabled')).toBe('true');
  screen.getByText('A project needs at least one status.');
  fireEvent.click(backlogDelete);
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menu')).toBeNull(); });

  openStatusDelete('Canceled');
  const dialog = deleteDialog();
  within(dialog).getByText('This status has no issues. Deleting it can’t be undone.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete status' }));
  await waitFor(() => {
    expect(screen.queryByText('Canceled', { selector: 'li span' })).toBeNull();
  });
  expect(sent).toEqual([{ mutation: 'DeleteStatus', id: 'canceled' }]);
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Statuses' }));
  });
});

test('moves a deleted status’s issues to the nearest status by default, or to another chosen status', async () => {
  const { sent } = await openSettings();
  openStatusDelete('To do');
  const dialog = deleteDialog();
  within(dialog).getByText('3 issues have this status. Choose whether to move them to another status or delete them too.');
  expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: /^Move them/ }).checked).toBe(true);
  expect(within(dialog).getByRole('button', { name: /Move issues to/ }).textContent).toContain('Backlog');
  const picker = within(dialog).getByRole('button', { name: /Move issues to/ });
  fireEvent.keyDown(picker, { key: 'Enter' });
  expect(screen.getByRole('menuitemradio', { name: 'Backlog' })).toBeTruthy();
  fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
  await waitFor(() => { expect(screen.queryByRole('menuitemradio', { name: 'Backlog' })).toBeNull(); });
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.keyDown(picker, { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'In progress' }));
  expect(picker.textContent).toContain('In progress');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 3 issues and delete' }));
  await waitFor(() => {
    expect(screen.queryByText('To do', { selector: 'li span' })).toBeNull();
  });
  expect(sent).toEqual([{ mutation: 'DeleteStatus', id: 'todo', moveTo: 'progress' }]);
  expect(statusRow('In progress').textContent).toContain('In progress5 issues');
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Statuses' }));
  });
});

test('deletes a status together with its issues only after confirming the exact count', async () => {
  const { sent } = await openSettings();
  openStatusDelete('In progress');
  const dialog = deleteDialog();
  within(dialog).getByText('2 issues have this status. Choose whether to move them to another status or delete them too.');
  expect(within(dialog).getByRole('button', { name: /Move issues to/ }).textContent).toContain('In review');
  fireEvent.click(within(dialog).getByRole('radio', { name: /^Delete the 2 issues too/ }));
  within(dialog).getByText('They can’t be restored.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete status and 2 issues' }));
  await waitFor(() => {
    expect(screen.queryByText('In progress', { selector: 'li span' })).toBeNull();
  });
  expect(sent).toEqual([{ mutation: 'DeleteStatus', id: 'progress', expectedIssues: 2 }]);
});

test('asks again when the number of issues changed, resets to moving them, and keeps the chosen target', async () => {
  const { sent, stored } = await openSettings();
  openStatusDelete('In progress');
  const dialog = deleteDialog();
  fireEvent.keyDown(within(dialog).getByRole('button', { name: /Move issues to/ }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Backlog' }));
  fireEvent.click(within(dialog).getByRole('radio', { name: /^Delete the 2 issues too/ }));
  stored.statuses = stored.statuses.map((one) => (one.id === 'progress' ? { ...one, issueCount: 3 } : one));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete status and 2 issues' }));
  expect((await within(dialog).findByRole('alert')).textContent).toContain('This status now has 3 issues. Nothing was deleted.');
  await within(dialog).findByText('3 issues have this status. Choose whether to move them to another status or delete them too.');
  expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: /^Move them/ }).checked).toBe(true);
  expect(within(dialog).getByRole('button', { name: /Move issues to/ }).textContent).toContain('Backlog');
  expect(statusRow('In progress').textContent).toContain('In progress3 issues');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 3 issues and delete' }));
  await waitFor(() => {
    expect(screen.queryByText('In progress', { selector: 'li span' })).toBeNull();
  });
  expect(sent).toEqual([
    { mutation: 'DeleteStatus', id: 'progress', expectedIssues: 2 },
    { mutation: 'DeleteStatus', id: 'progress', moveTo: 'backlog' },
  ]);
});

test('asks again when issues arrive on a status that had none, and updates the suggested target', async () => {
  const { sent, stored } = await openSettings();
  openStatusDelete('Canceled');
  const dialog = deleteDialog();
  stored.statuses = [
    ...stored.statuses.map((one) => (one.id === 'canceled' ? { ...one, issueCount: 1 } : one)),
    makeStatus('dropped', 'Dropped', 'CANCELED', 'RED', 0),
  ];
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete status' }));
  await within(dialog).findByText('1 issue has this status. Choose whether to move it to another status or delete it too.');
  expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: /^Move it/ }).checked).toBe(true);
  expect(within(dialog).getByRole('button', { name: /Move issues to/ }).textContent).toContain('Dropped');
  await within(dialog).findByRole('alert');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move issue and delete' }));
  await waitFor(() => {
    expect(screen.queryByText('Canceled', { selector: 'li span' })).toBeNull();
  });
  expect(sent).toEqual([
    { mutation: 'DeleteStatus', id: 'canceled' },
    { mutation: 'DeleteStatus', id: 'canceled', moveTo: 'dropped' },
  ]);
});

test('keeps the delete window open when the server is unreachable, disables its controls, and sends once', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent } = await openSettings({ refusals: ['lost', waiting.promise] });
  openStatusDelete('In progress');
  const dialog = deleteDialog();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 2 issues and delete' }));
  expect((await within(dialog).findByRole('alert')).textContent).toContain('Can’t reach the server');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 2 issues and delete' }));
  await within(dialog).findByRole('button', { name: 'Deleting…' });
  expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Deleting…' }).getAttribute('aria-disabled')).toBe('true');
  expect(within(dialog).getByRole<HTMLInputElement>('radio', { name: /^Move them/ }).disabled).toBe(true);
  expect(within(dialog).getByRole('button', { name: 'Cancel' }).getAttribute('aria-disabled')).toBe('true');
  pressEscape(dialog as HTMLDialogElement);
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Deleting…' }));
  await waitFor(() => { expect(sent).toHaveLength(2); });
  waiting.resolve(refusal('NOT_ALLOWED', 'Only admins can do this.'));
  await within(dialog).findByText('Only admins can do this.');
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(sent).toHaveLength(2);
});

test('cancel and Escape close the delete window and return the focus to its menu button', async () => {
  await openSettings();
  openStatusDelete('Canceled');
  fireEvent.click(within(deleteDialog()).getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Canceled' }));
  openStatusDelete('Canceled');
  pressEscape(deleteDialog() as HTMLDialogElement);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Actions for Canceled' }));
});

test('refreshes the target picker when the chosen target disappears before deleting', async () => {
  const { sent, stored } = await openSettings();
  openStatusDelete('In progress');
  const dialog = deleteDialog();
  fireEvent.keyDown(within(dialog).getByRole('button', { name: /Move issues to/ }), { key: 'Enter' });
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'In review' }));
  stored.statuses = stored.statuses.filter((one) => one.id !== 'review');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 2 issues and delete' }));
  expect((await within(dialog).findByRole('alert')).textContent).toContain('There is no such status.');
  expect(within(dialog).getByRole('button', { name: /Move issues to/ }).textContent).toContain('Backlog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Move 2 issues and delete' }));
  await waitFor(() => { expect(screen.queryByText('In progress', { selector: 'li span' })).toBeNull(); });
  expect(sent).toEqual([
    { mutation: 'DeleteStatus', id: 'progress', moveTo: 'review' },
    { mutation: 'DeleteStatus', id: 'progress', moveTo: 'backlog' },
  ]);
});

test('keeps partially loaded issue caches consistent when a status is deleted', () => {
  const queryClient = new QueryClient();
  const settings: ProjectSettings = {
    ...project('Boulder', 'BLDR'),
    description: null,
    hasIssues: true,
    archivedAt: null,
    links: [],
    statuses: [
      makeStatus('backlog', 'Backlog', 'NOT_STARTED', 'GRAY', 5, true),
      makeStatus('progress', 'In progress', 'ACTIVE', 'YELLOW', 2),
      makeStatus('review', 'In review', 'ACTIVE', 'PURPLE', 9),
    ],
  };
  const issuesData: NonNullable<ProjectIssuesQuery['project']> = {
    id: settings.id,
    statuses: [
      { ...makeStatus('backlog', 'Backlog', 'NOT_STARTED', 'GRAY', 5), issues: { issues: listedIssues(1, 2), next: 'more' } },
      { ...makeStatus('progress', 'In progress', 'ACTIVE', 'YELLOW', 2), issues: { issues: listedIssues(3, 4), next: null } },
      { ...makeStatus('review', 'In review', 'ACTIVE', 'PURPLE', 4), issues: { issues: listedIssues(5, 6), next: 'more' } },
    ],
  };
  const key = (part: string) => [...PROJECTS_KEY, 'BLDR', part];
  queryClient.setQueryData(key('settings'), settings);
  queryClient.setQueryData(key('issues'), issuesData);
  deleteStatusInCache(queryClient, 'BLDR', { id: 'review', issueCount: 9 }, 'backlog');
  expect(queryClient.getQueryData<ProjectSettings>(key('settings'))?.statuses.find((one) => one.id === 'backlog')?.issueCount).toBe(14);
  const cachedIssues = queryClient.getQueryData<NonNullable<ProjectIssuesQuery['project']>>(key('issues'));
  expect(cachedIssues?.statuses.map((one) => [one.id, one.issueCount, one.issues.next])).toEqual([
    ['backlog', 9, 'more'],
    ['progress', 2, null],
  ]);
  queryClient.setQueryData(key('settings'), { ...settings, hasIssues: true, openIssueCount: 1, statuses: [makeStatus('progress', 'In progress', 'ACTIVE', 'YELLOW', 1)] });
  deleteStatusInCache(queryClient, 'BLDR', { id: 'progress', issueCount: 1 });
  expect(queryClient.getQueryData<ProjectSettings>(key('settings'))).toMatchObject({ hasIssues: false, openIssueCount: 0 });
});

test('closes the delete window and moves the focus when the status disappears meanwhile', async () => {
  const { stored } = await openSettings({ refusals: [refusal('NOT_FOUND', 'There is no such status.')] });
  openStatusDelete('Canceled');
  const dialog = deleteDialog();
  stored.statuses = stored.statuses.filter((one) => one.id !== 'canceled');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete status' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  expect(screen.queryByText('Canceled', { selector: 'li span' })).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Statuses' }));
  });
});
