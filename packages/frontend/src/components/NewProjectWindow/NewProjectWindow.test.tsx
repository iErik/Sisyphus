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
  refusals?: (Answer | 'lost')[];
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
      if (refused === 'lost') throw new TypeError('Failed to fetch');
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
  // Both have another name for the first project.
  fireEvent.click(screen.getByRole('button', { name: /project$/ }));
  const dialog = await screen.findByRole<HTMLDialogElement>('dialog', { name: /project$/ });
  return { sent, suggestedFor, listed, dialog };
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
  type('Name', ' ');
  await expectPrefix('');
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

test('creates one project, however often someone presses, and nothing changes meanwhile', async () => {
  const waiting = Promise.withResolvers<object>();
  const { sent, dialog } = await openWindow({ refusals: [waiting.promise] });
  sendForm({ Name: 'Boulder', [PREFIX]: 'BLDR' }, 'Create project');
  fireEvent.click(await screen.findByRole('button', { name: 'Creating project…' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  pressEscape(dialog);
  expect(dialog.isConnected && dialog.open).toBe(true);
  type('Name', 'Homelab');
  type(PREFIX, 'HOME');
  fireEvent.click(screen.getByRole('radio', { name: 'Pink' }));
  expect([field('Name').value, field(PREFIX).value]).toEqual(['Boulder', 'BLDR']);
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Orange' }).checked).toBe(true);
  expect(field(DESCRIPTION).readOnly).toBe(true);
  expect(sent).toHaveLength(1);
  waiting.resolve(refusal('NOT_ALLOWED', 'Only an admin can do this.'));
  expect((await screen.findByRole('alert')).textContent).toBe('Only an admin can do this.');
  pressEscape(dialog);
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('sends the same prefix again after an answer got lost, so that no second project appears', async () => {
  // By now, the server would suggest another one.
  const suggestions = ['READ', 'READ2'];
  const { sent } = await openWindow({
    suggest: () => ({ data: { suggestedPrefix: suggestions.shift() } }),
    refusals: ['lost', refusal('PREFIX_IN_USE', TAKEN)],
  });
  sendForm({ Name: 'Reading list' }, 'Create project');
  await screen.findByRole('alert');
  await new Promise((resolve) => setTimeout(resolve, 400));
  expect(field(PREFIX).value).toBe('READ');
  sendForm({}, 'Create project');
  await screen.findByText(TAKEN);
  expect(sent.map(({ prefix }) => prefix)).toEqual(['READ', 'READ']);
});

test('keeps the color when someone else uses it meanwhile', async () => {
  const { listed } = await openWindow({ refusals: [refusal('PREFIX_IN_USE', TAKEN)] });
  listed.push(colored('ORANGE'));
  // Refreshes the list, which is behind the window.
  sendForm({ Name: 'Boulder', [PREFIX]: 'BLDR' }, 'Create project');
  await screen.findByText('ORANGE');
  expect(screen.getByRole<HTMLInputElement>('radio', { name: 'Orange' }).checked).toBe(true);
});

test('shows no example for a prefix that the server would refuse', async () => {
  await openWindow();
  // Its capitals are "SS".
  type(PREFIX, 'ß');
  expect(noteOf(PREFIX)).toBe('Filled in from the name, with 2 to 6 letters or numbers.');
});
