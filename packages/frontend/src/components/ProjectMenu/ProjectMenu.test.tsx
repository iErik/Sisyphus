import { fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { ADA, mockFetch, openApp, project, server } from '../../testing/open-app.tsx';
import { answerProjects } from '../../testing/projects.ts';

const fetchMock = mockFetch();
const PROJECTS = [{ ...project('Boulder', 'BLDR'), openIssueCount: 9 }, project('Field notes', 'FN'), project('Homelab', 'LAB')];

beforeEach(() => {
  // jsdom doesn't have it.
  Element.prototype.scrollIntoView = vi.fn();
});

/** Opens the menu inside Field notes, and returns its search field. */
async function open(projects = PROJECTS) {
  answerProjects(fetchMock, projects);
  openApp('/projects/FN');
  fireEvent.click(await screen.findByRole('button', { name: 'Field notes, project menu' }));
  await screen.findByRole('option', { name: /^Field notes/ });
  return screen.getByRole('combobox', { name: 'Find a project' });
}
const nameOf = (option: Element) => option.textContent.replace(/\d+ open$|(?<=settings).+$/, '');
const listOptions = () => screen.queryAllByRole('option').map(nameOf);
const press = (field: HTMLElement, ...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(field, { key });
};
/** The name of the option that Enter would open, the way a screen reader finds it. */
const findCurrent = (field: HTMLElement) => {
  const option = document.getElementById(field.getAttribute('aria-activedescendant') ?? '');
  expect(screen.queryAllByRole('option', { selected: true })).toEqual(option ? [option] : []);
  return option ? nameOf(option) : undefined;
};

test('lists the projects and the start page, and begins at the open one', async () => {
  const field = await open();
  expect(listOptions()).toEqual(['Boulder', 'Field notes', 'Homelab', 'Home', 'Project settings', 'New project']);
  expect(document.activeElement).toBe(field);
  expect(findCurrent(field)).toBe('Field notes');
  const marked = screen.getAllByRole('option').filter((option) => option.ariaCurrent === 'page');
  expect(marked.map(nameOf)).toEqual(['Field notes']);
  screen.getByText('9 open');
});

test('moves with the arrow keys, also around the ends', async () => {
  const field = await open();
  const visited = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp'].map((key) => {
    press(field, key);
    return findCurrent(field);
  });
  expect(visited).toEqual(['Homelab', 'Home', 'Project settings', 'New project', 'Boulder', 'New project']);
});

test.each([
  ['LAB', 'Homelab'],
  [' field ', 'Field notes'],
  ['bldr', 'Boulder'],
])('finds a project with %j, by name or prefix, and opens it with Enter', async (search, name) => {
  const field = await open();
  fireEvent.change(field, { target: { value: search } });
  expect(listOptions()).toEqual([name]);
  press(field, 'Enter');
  await screen.findByRole('heading', { name });
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('starts at the first result again when the search changes', async () => {
  const field = await open();
  press(field, 'ArrowDown');
  fireEvent.change(field, { target: { value: 'o' } });
  expect(listOptions()).toEqual(['Boulder', 'Field notes', 'Homelab']);
  expect(findCurrent(field)).toBe('Boulder');
  press(field, 'ArrowUp');
  expect(findCurrent(field)).toBe('Homelab');
});

test('says when no project matches, and Enter leads nowhere', async () => {
  const field = await open();
  fireEvent.change(field, { target: { value: 'home page' } });
  screen.getByText('No project matches.');
  expect(listOptions()).toEqual([]);
  expect(field.getAttribute('aria-expanded')).toBe('false');
  press(field, 'ArrowDown', 'Enter');
  expect(window.location.pathname).toBe('/projects/FN');
  expect(findCurrent(field)).toBeUndefined();
});

test('leaves the keys alone while someone composes a word', async () => {
  const field = await open();
  fireEvent.keyDown(field, { key: 'ArrowDown', isComposing: true });
  expect(findCurrent(field)).toBe('Field notes');
});

test('opens what someone clicks, such as the start page', async () => {
  await open();
  fireEvent.click(screen.getByRole('option', { name: 'Home' }));
  await screen.findByRole('heading', { name: 'Projects' });
  expect(window.location.pathname).toBe('/');
});

test('begins at the first project inside one that the list leaves out', async () => {
  const field = await open();
  answerProjects(fetchMock, [project('Boulder', 'BLDR')]);
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Field notes, project menu' }));
  await vi.waitFor(() => {
    expect(listOptions()).toEqual(['Boulder', 'Home', 'Project settings', 'New project']);
  });
  expect(findCurrent(screen.getByRole('combobox'))).toBe('Boulder');
});

test('says nothing about matches without a search, also when the list is empty', async () => {
  await open([project('Field notes', 'FN')]);
  answerProjects(fetchMock, []);
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Escape' });
  fireEvent.click(screen.getByRole('button', { name: 'Field notes, project menu' }));
  await vi.waitFor(() => {
    expect(listOptions()).toEqual(['Home', 'Project settings', 'New project']);
  });
  expect(screen.queryByText('No project matches.')).toBeNull();
});

test('offers members no new project', async () => {
  server.account = { ...ADA, role: 'member' };
  await open();
  expect(listOptions()).toEqual(['Boulder', 'Field notes', 'Homelab', 'Home', 'Project settings']);
});
