import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { ADA, archivedProject, mockFetch, openApp, project, server } from '../../testing/open-app.tsx';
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

const ARCHIVED = 'Archived projects';
const backButton = () => screen.queryByRole('button', { name: /^Archived projects, back/ });
/** Opens the menu with two archived projects, and goes to them with the keyboard. */
async function openArchived() {
  const archived = [archivedProject('Kitchen', 'KIT'), archivedProject('Old website', 'OLD')];
  const field = await open([...PROJECTS, ...archived]);
  while (findCurrent(field) !== ARCHIVED) press(field, 'ArrowDown');
  press(field, 'Enter');
  return within(screen.getByRole('list', { name: ARCHIVED }));
}

test('leaves archived projects out, and shows them after another click', async () => {
  const list = await openArchived();
  expect(document.activeElement).toBe(backButton());
  expect(list.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
    ['Kitchen', '/projects/KIT'],
    ['Old website', '/projects/OLD'],
  ]);
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(list.getByRole('link', { name: 'Kitchen' }));
  await screen.findByText('This project is archived.');
  expect(window.location.pathname).toBe('/projects/KIT');
  expect(backButton()).toBeNull();
});

test('never finds archived projects in a search', async () => {
  const field = await open([...PROJECTS, archivedProject('Old homelab', 'OLD')]);
  expect(listOptions()).toEqual([
    ...['Boulder', 'Field notes', 'Homelab', 'Home', 'Project settings', 'New project'],
    ARCHIVED,
  ]);
  fireEvent.change(field, { target: { value: 'homelab' } });
  expect(listOptions()).toEqual(['Homelab']);
});

test('goes back from the archived projects with Escape, which then closes the menu', async () => {
  await openArchived();
  fireEvent.keyDown(document, { key: 'Escape' });
  const field = screen.getByRole('combobox');
  expect(document.activeElement).toBe(field);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(backButton()).toBeNull();
});

test('starts with the other projects each time it opens', async () => {
  await openArchived();
  const trigger = screen.getByRole('button', { name: 'Field notes, project menu' });
  fireEvent.click(trigger);
  expect(backButton()).toBeNull();
  fireEvent.click(trigger);
  screen.getByRole('combobox');
});

test('restores projects one after the other, and goes back after the last', async () => {
  const list = await openArchived();
  const kitchen = list.getByRole('button', { name: 'Restore Kitchen' });
  const waiting = Promise.withResolvers<undefined>();
  const answer = fetchMock.getMockImplementation();
  fetchMock.mockImplementationOnce(async (url, init) => {
    await waiting.promise;
    return answer?.(url, init) ?? Response.error();
  });
  kitchen.focus();
  fireEvent.click(kitchen);
  await list.findByRole('button', { name: 'Restoring… Kitchen' });
  waiting.resolve(undefined);
  await waitFor(() => {
    expect(list.getAllByRole('link').map((link) => link.textContent)).toEqual(['Old website']);
  });
  await waitFor(() => {
    expect(document.activeElement).toBe(backButton());
  });
  fireEvent.click(list.getByRole('button', { name: 'Restore Old website' }));
  const field = await screen.findByRole('combobox');
  expect(document.activeElement).toBe(field);
  expect(listOptions()).toEqual([
    ...['Boulder', 'Field notes', 'Homelab', 'Kitchen', 'Old website'],
    ...['Home', 'Project settings', 'New project'],
  ]);
  // Restoring never leads anywhere.
  expect(window.location.pathname).toBe('/projects/FN');
});

test('keeps the focus, and the search, when others archive and restore projects meanwhile', async () => {
  const old = archivedProject('Old website', 'OLD');
  const kitchen = archivedProject('Kitchen', 'KIT');
  const field = await open([...PROJECTS, old, kitchen]);
  const refresh = (change: () => void) => {
    change();
    window.dispatchEvent(new Event('visibilitychange'));
  };
  press(field, 'ArrowUp');
  while (findCurrent(field) !== ARCHIVED) press(field, 'ArrowDown');
  press(field, 'Enter');
  refresh(() => {
    kitchen.archivedAt = null;
  });
  await waitFor(() => {
    expect(screen.queryByText('Kitchen')).toBeNull();
  });
  screen.getByRole('button', { name: 'Restore Old website' }).focus();
  refresh(() => {
    [old.archivedAt, kitchen.archivedAt] = [null, '2026-12-01T00:00:00.000Z'];
  });
  await screen.findByText('Kitchen');
  expect(document.activeElement).toBe(backButton());

  refresh(() => {
    kitchen.archivedAt = null;
  });
  const search = await screen.findByRole('combobox');
  refresh(() => {
    old.archivedAt = '2026-12-01T00:00:00.000Z';
  });
  await waitFor(() => {
    expect(listOptions()).toContain(ARCHIVED);
  });
  expect(document.activeElement).toBe(search);
});

test('says why restoring failed, next to the project', async () => {
  const list = await openArchived();
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  fireEvent.click(list.getByRole('button', { name: 'Restore Old website' }));
  const row = within(list.getAllByRole('listitem').at(-1) ?? document.body);
  await waitFor(() => {
    expect(row.getByRole('alert').textContent).toContain('Can’t reach the server');
  });
  row.getByRole('button', { name: 'Restore Old website' });
});

test('shows members the archived projects, without a way to restore them', async () => {
  server.account = { ...ADA, role: 'member' };
  const list = await openArchived();
  expect(list.getAllByRole('link')).toHaveLength(2);
  expect(list.queryByRole('button')).toBeNull();
});

test('shows the open project’s links, hides extras behind Show more, and hides all while searching', async () => {
  const links = Array.from({ length: 7 }, (_, i) => ({
    id: `l-${i.toString()}`, name: i === 3 ? null : `Link ${(i + 1).toString()}`, url: `https://example${(i + 1).toString()}.com/page`,
  }));
  const field = await open([project('Boulder', 'BLDR'), { ...project('Field notes', 'FN'), links }]);
  const options = () => screen.queryAllByRole('option');
  const first = options().find((el) => el.textContent.includes('Link 1')) as HTMLAnchorElement | undefined;
  expect([first?.href, first?.target, first?.rel]).toEqual(['https://example1.com/page', '_blank', 'noopener noreferrer']);
  expect(options().some((el) => el.textContent === 'Show 2 more')).toBe(true);
  expect(options().some((el) => el.textContent.includes('Link 6'))).toBe(false);
  while (findCurrent(field) !== 'Show 2 more') press(field, 'ArrowDown');
  press(field, 'Enter');
  expect([options().some((el) => el.textContent.includes('Link 6')), options().some((el) => el.textContent === 'Show 2 more')]).toEqual([true, false]);
  fireEvent.change(field, { target: { value: 'bldr' } });
  expect(listOptions()).toEqual(['Boulder']);
});
