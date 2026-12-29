import { fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test } from 'vitest';
import { pressEscape } from '../../testing/dialogs.ts';
import { field, noteOf, sendForm } from '../../testing/forms.ts';
import { mockFetch, openApp, project, readQuery } from '../../testing/open-app.tsx';
import type { Project } from '../../utils/projects.ts';

const fetchMock = mockFetch();
const DESCRIPTION = 'Description (optional)';
const PREFIX = 'Issue prefix';
const colored = (color: Project['color']) => ({ ...project(color, color.slice(0, 4)), color });
const TAKEN = 'Boulder uses this prefix. Choose another one.';
const refusal = (code: string, message: string) => ({ errors: [{ message, extensions: { code } }] });

type Answer = object | Promise<object>;
interface Answers {
  projects?: Project[];
  /** Suggests the first four letters by default. */
  suggest?: (name: string) => Answer;
  /** What the server says to each request, one after the other. Without one, it creates the project. */
  refusals?: Answer[];
}

/** Opens the window from the start page. */
async function openWindow({ projects = [], suggest, refusals = [] }: Answers = {}) {
  const sent: Record<string, string>[] = [];
  const suggestedFor: string[] = [];
  const listed = [...projects];
  const suggestion = (name: string) => ({ data: { suggestedPrefix: name.slice(0, 4).toUpperCase() } });
  fetchMock.mockImplementation(async (_, init) => {
    const { name, variables } = readQuery(init);
    const details = variables as Record<'name' | 'prefix' | 'color', string>;
    if (name === 'Projects') return Response.json({ data: { projects: listed } });
    if (name === 'SuggestedPrefix') {
      suggestedFor.push(details.name);
      return Response.json(await (suggest ?? suggestion)(details.name));
    }
    if (name === 'CreateProject') {
      sent.push(details);
      const refused = refusals.shift();
      if (refused) return Response.json(await refused);
      const created = project(details.name, details.prefix.toUpperCase());
      listed.push(created);
      return Response.json({ data: { createProject: created } });
    }
    return Response.json({ data: { project: listed.find(({ prefix }) => prefix === details.prefix) } });
  });
  openApp();
  await waitFor(() => {
    expect(screen.queryByText('Loading projects…')).toBeNull();
  });
  fireEvent.click(screen.getByRole('button', { name: 'New project' }));
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: 'New project' });
  return { sent, suggestedFor, dialog };
}
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const expectPrefix = (prefix: string) =>
  waitFor(() => {
    expect(field(PREFIX).value).toBe(prefix);
  });

test('creates a project with the suggested prefix, and opens its page', async () => {
  const { sent, suggestedFor } = await openWindow();
  expect(noteOf(PREFIX)).toBe('Filled in from the name, with 2 to 6 letters or numbers.');
  type('Name', 'Read');
  await new Promise((resolve) => setTimeout(resolve, 50));
  type('Name', ' Reading list ');
  await expectPrefix('READ');
  // Only once, when someone stops typing.
  expect(suggestedFor).toEqual(['Reading list']);
  expect(noteOf(PREFIX)).toContain('Issues are numbered READ-1, READ-2 and so on.');
  fireEvent.click(screen.getByRole('radio', { name: 'Purple' }));
  sendForm({ [DESCRIPTION]: ' Books\nand articles ' }, 'Create project');
  await screen.findByRole('heading', { name: 'Reading list' });
  expect(window.location.pathname).toBe('/projects/READ');
  expect(screen.queryByRole('dialog')).toBeNull();
  const [description, color] = ['Books\nand articles', 'PURPLE'];
  expect(sent).toEqual([{ name: 'Reading list', description, color, prefix: 'READ' }]);
});

test('asks for the prefix of the latest name when someone is faster than the suggestion', async () => {
  const { sent } = await openWindow();
  type('Name', 'Boulder');
  await expectPrefix('BOUL');
  sendForm({ Name: 'Homelab' }, 'Create project');
  await screen.findByRole('heading', { name: 'Homelab' });
  expect(sent).toMatchObject([{ prefix: 'HOME' }]);
});

test('never replaces a prefix that someone typed, also when a suggestion arrives late', async () => {
  const late = Promise.withResolvers<object>();
  const { sent, suggestedFor } = await openWindow({ suggest: () => late.promise });
  type('Name', 'Reading list');
  await waitFor(() => {
    expect(suggestedFor).toHaveLength(1);
  });
  type(PREFIX, 'rl');
  late.resolve({ data: { suggestedPrefix: 'READ' } });
  type('Name', 'Reading lists');
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(field(PREFIX).value).toBe('rl');
  expect(suggestedFor).toHaveLength(1);
  expect(noteOf(PREFIX)).toContain('RL-1');
  sendForm({}, 'Create project');
  await screen.findByRole('heading', { name: 'Reading lists' });
  expect(sent).toMatchObject([{ prefix: 'rl' }]);
});

test('empties the suggested prefix along with the name', async () => {
  await openWindow();
  type('Name', 'Boulder');
  await expectPrefix('BOUL');
  type('Name', ' ');
  await expectPrefix('');
});

test('says next to each field what is wrong with it, keeps the texts, and sends nothing', async () => {
  const { sent } = await openWindow();
  sendForm({ Name: ' ', [DESCRIPTION]: 'a'.repeat(1001), [PREFIX]: 'READ 2!' }, 'Create project');
  expect(noteOf('Name')).toBe('Enter a name for the project.');
  expect(noteOf(DESCRIPTION)).toBe('Use up to 1000 characters.');
  expect(noteOf(PREFIX)).toBe('Use 2 to 6 letters or numbers, starting with a letter.');
  expect(document.activeElement).toBe(field('Name'));
  expect(field(PREFIX).value).toBe('READ 2!');
  sendForm({ Name: '🪨'.repeat(101) }, 'Create project');
  expect(noteOf('Name')).toBe('Use up to 100 characters, on one line.');
  sendForm({ Name: '🪨'.repeat(100), [DESCRIPTION]: '' }, 'Create project');
  expect(document.activeElement).toBe(field(PREFIX));
  expect(sent).toEqual([]);
});

test('says next to the prefix that it is taken, until another one works', async () => {
  const { sent } = await openWindow({ refusals: [refusal('PREFIX_IN_USE', TAKEN)] });
  sendForm({ Name: 'Reading list', [DESCRIPTION]: 'Books', [PREFIX]: 'BLDR' }, 'Create project');
  await screen.findByText(TAKEN);
  expect(noteOf(PREFIX)).toBe(TAKEN);
  expect(screen.queryByRole('alert')).toBeNull();
  expect([field('Name').value, field(DESCRIPTION).value]).toEqual(['Reading list', 'Books']);
  sendForm({ [PREFIX]: 'READ' }, 'Create project');
  await screen.findByRole('heading', { name: 'Reading list' });
  expect(sent.map(({ prefix }) => prefix)).toEqual(['BLDR', 'READ']);
});

test('keeps what was typed when the server is unreachable, also for the suggestion', async () => {
  const { sent } = await openWindow({ suggest: () => Promise.reject(new TypeError('Failed to fetch')) });
  sendForm({ Name: 'Reading list', [DESCRIPTION]: 'Books' }, 'Create project');
  expect((await screen.findByRole('alert')).textContent).toContain('Can’t reach the server');
  expect([field('Name').value, field(DESCRIPTION).value]).toEqual(['Reading list', 'Books']);
  expect(sent).toEqual([]);
});

test.each([
  [[], 'Orange'],
  [['ORANGE', 'GREEN'], 'Blue'],
  [['ORANGE', 'BLUE', 'GREEN', 'PURPLE', 'PINK', 'GRAY'], 'Orange'],
] as const)('with %j in use, the color starts as %s', async (colors, expected) => {
  await openWindow({ projects: colors.map(colored) });
  expect(screen.getByRole<HTMLInputElement>('radio', { name: expected }).checked).toBe(true);
});

test('creates one project, however often someone presses, and stays open meanwhile', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent, dialog } = await openWindow({ refusals: [waiting.promise] });
  sendForm({ Name: 'Boulder', [PREFIX]: 'BLDR' }, 'Create project');
  fireEvent.click(await screen.findByRole('button', { name: 'Creating project…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  pressEscape(dialog);
  expect(dialog.isConnected && dialog.open).toBe(true);
  expect(sent).toHaveLength(1);
  waiting.resolve(refusal('NOT_ALLOWED', 'Only an admin can do this.'));
  expect((await screen.findByRole('alert')).textContent).toBe('Only an admin can do this.');
  pressEscape(dialog);
  expect(screen.queryByRole('dialog')).toBeNull();
});
