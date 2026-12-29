import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { ADA, mockFetch, openApp, project, readQuery, server } from '../../testing/open-app.tsx';
import type { ProjectSettings } from '../../utils/projects.ts';

const fetchMock = mockFetch();
const PREFIX = 'Issue prefix';
const SAVE = 'Save changes';
const LOCKED = 'The prefix can’t change, because this project already has issues that use it.';
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });

type Answer = object | Promise<object> | 'lost';

/** Opens the settings of Boulder. The server refuses changes with these answers first, then saves them. */
async function openSettings({ hasIssues = false, refusals = [] as Answer[], path = '/projects/BLDR/settings' } = {}) {
  const stored: ProjectSettings = { ...project('Boulder', 'BLDR'), hasIssues };
  const sent: object[] = [];
  fetchMock.mockImplementation(async (_, init) => {
    const { name, variables } = readQuery(init);
    const projects = [stored, project('Homelab', 'LAB')];
    if (name === 'Projects') return Response.json({ data: { projects } });
    if (name === 'ChangeProject') {
      sent.push(variables);
      const refused = refusals.shift();
      if (refused === 'lost') throw new TypeError('Failed to fetch');
      if (refused) return Response.json(await refused);
      const { prefix = stored.prefix, ...others } = variables as Partial<ProjectSettings>;
      Object.assign(stored, others, { prefix: prefix.toUpperCase() });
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
  await openSettings();
  screen.getByText('Only admins can change project settings.');
  expect([field('Name').readOnly, field(PREFIX).readOnly]).toEqual([true, true]);
  screen.getByText('Blue');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: SAVE })).toBeNull();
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
