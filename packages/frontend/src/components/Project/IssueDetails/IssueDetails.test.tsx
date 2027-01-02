import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../../testing/dialogs.ts';
import { issues, status } from '../../../testing/issues.ts';
import { mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';
import { canEditInMilkdown } from '../DescriptionEditor/MarkdownSafety.ts';
import { loadFormattedMarkdown } from '../Markdown/Markdown.tsx';

const UNSAFE = 'Text\n\n[unused]: https://example.com';
const FIRST = 'First change\n\n[unused]: https://example.com';
const SECOND = 'Second change\n\n[unused]: https://example.com';
const fetchMock = mockFetch();
const TODO = status('To do', 'NOT_STARTED', issues(1, 2));
const DONE = status('Done', 'DONE', issues(9));
const TODO_STATUS = { name: TODO.name, color: TODO.color, category: TODO.category };
const BASE_ISSUE = {
  ...issues(1)[0],
  description: UNSAFE,
  descriptionVersion: 1,
  status: TODO_STATUS,
};

beforeAll(async () => {
  await loadFormattedMarkdown();
  await import('../DescriptionEditor/MilkdownDescription/MilkdownDescription.tsx');
  await canEditInMilkdown('');
}, 30_000);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

type Answer = (variables: Record<string, unknown>) => Promise<Response>;
type Answers = Partial<Record<string, Answer>>;

function issue(id = 'BLDR-1', change: Partial<typeof BASE_ISSUE> = {}) {
  const number = Number(id.split('-')[1] ?? '1');
  return { ...BASE_ISSUE, id, title: `Push ${String(number)}`, ...change };
}

function answerIssue(id = 'BLDR-1', change: Partial<typeof BASE_ISSUE> = {}): Answer {
  return () => Promise.resolve(Response.json({ data: { issue: issue(id, change) } }));
}

/** Opens an address in Boulder, with custom answers for some requests. */
function open(path: string, answers: Answers = {}, archivedAt: string | null = null) {
  const boulder = { ...project('Boulder', 'BLDR'), archivedAt };
  answerProjects(fetchMock, [boulder, project('Homelab', 'LAB')], [TODO, DONE]);
  const answerRest = fetchMock.getMockImplementation();
  const allAnswers: Answers = {
    Issue: (variables) => answerIssue((variables as { id: string }).id)(variables),
    ...answers,
  };
  fetchMock.mockImplementation((url, init) => {
    const { name, variables } = readQuery(init) as { name: string; variables: Record<string, unknown> };
    const answer = allAnswers[name];
    return answer ? answer(variables) : (answerRest?.(url, init) ?? never());
  });
  openApp(path);
}

const never = () => new Promise<Response>(() => undefined);
const panel = (id = 'BLDR-1') => screen.findByRole('region', { name: `Issue ${id}` });
const windowFor = (id = 'BLDR-1') => screen.findByRole('dialog', { name: `Issue ${id}` });
const row = (number: number) => screen.findByRole('link', { name: new RegExp(`BLDR-${number.toString()}\\D`) });

function saved(description: string, version: number, change: Partial<typeof BASE_ISSUE> = {}): Response {
  return Response.json({ data: { changeIssue: issue('BLDR-1', { description, descriptionVersion: version, ...change }) } });
}

const ariaDisabled = (element: HTMLElement) => element.getAttribute('aria-disabled');

async function editorIn(container: HTMLElement) {
  return within(container).findByRole('textbox', { name: 'Description' }, { timeout: 5000 });
}

test('edits and saves a description, sends the version it started with, and sends nothing unchanged', async () => {
  const sent: { id: string; description: string; descriptionVersion: number }[] = [];
  const answers: Answers = {
    ChangeIssueDescription: (variables) => {
      sent.push(variables as { id: string; description: string; descriptionVersion: number });
      const version = sent.length === 1 ? 2 : 3;
      const description = sent[sent.length - 1]?.description ?? '';
      return Promise.resolve(saved(description, version));
    },
  };
  open('/projects/BLDR/issue/BLDR-1', answers);
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  expect(editor).toHaveProperty('value', UNSAFE);
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('true');
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  expect(sent).toEqual([]);

  fireEvent.change(editor, { target: { value: FIRST } });
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('false');
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(sent).toEqual([{ id: 'BLDR-1', description: FIRST, descriptionVersion: 1 }]);
  });
  await waitFor(() => {
    expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  });
  await opened.findByText('First change');
  await waitFor(() => {
    expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
  });

  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const again = await editorIn(await panel());
  expect(again).toHaveProperty('value', FIRST);
  fireEvent.change(again, { target: { value: SECOND } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(sent[1]).toEqual({ id: 'BLDR-1', description: SECOND, descriptionVersion: 2 });
  });
});

test('shows Add a description when empty, and opens the editor', async () => {
  open('/projects/BLDR/issue/BLDR-1', {
    Issue: answerIssue('BLDR-1', { description: '', descriptionVersion: 1 }),
  });
  const opened = within(await panel());
  fireEvent.click(await opened.findByRole('button', { name: 'Add a description' }));
  const editor = await editorIn(await panel());
  expect(editor.getAttribute('contenteditable')).toBe('true');
  fireEvent.keyDown(editor, { key: 'Escape' });
  await waitFor(() => {
    expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  });
});

test('keeps the text with the server’s reason when saving fails', async () => {
  open('/projects/BLDR/issue/BLDR-1', {
    ChangeIssueDescription: () =>
      Promise.resolve(Response.json({
        errors: [{ message: 'Someone changed this description in the meantime.', extensions: { code: 'DESCRIPTION_CHANGED' } }],
      })),
  });
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: 'New text' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  expect((await opened.findByRole('alert')).textContent).toContain('Someone changed this description in the meantime.');
  expect(editor).toHaveProperty('value', 'New text');
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();
});

test('closes the editor on Escape only when unchanged, and Cancel throws the draft away', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());

  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));

  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const changed = await editorIn(await panel());
  fireEvent.change(changed, { target: { value: 'Draft' } });
  fireEvent.keyDown(changed, { key: 'Escape' });
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();

  fireEvent.click(opened.getByRole('button', { name: 'Cancel' }));
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const fresh = await editorIn(await panel());
  expect(fresh).toHaveProperty('value', UNSAFE);

  fireEvent.keyDown(fresh, { key: 'Escape' });
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
  fireEvent.keyDown(document.body, { key: 'Escape' });
  await waitFor(() => {
    expect(screen.queryByRole('region', { name: 'Issue BLDR-1' })).toBeNull();
  });
});

test('keeps Escape from closing the surface while the editor has unsaved text, wherever the focus is', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: 'Draft from the header' } });

  const expand = opened.getByRole('button', { name: 'Expand issue' });
  expand.focus();
  fireEvent.keyDown(expand, { key: 'Escape' });
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();

  const details = opened.getByRole('group', { name: 'Details' });
  details.focus();
  fireEvent.keyDown(details, { key: 'Escape' });
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();
});

test('closes the editor on Escape from outside while unchanged, without closing the panel', async () => {
  open('/projects/BLDR/issue/BLDR-1');
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  await editorIn(await panel());
  const expand = opened.getByRole('button', { name: 'Expand issue' });
  expand.focus();
  fireEvent.keyDown(expand, { key: 'Escape' });
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
});

test('keeps the editor baseline when a refetch loads a newer description, so saving conflicts', async () => {
  const original = 'Original\n\n[unused]: https://example.com';
  const newer = 'Newer from elsewhere\n\n[unused]: https://example.com';
  const edited = 'My edit\n\n[unused]: https://example.com';
  let serverTitle = 'Push 1';
  let serverText = original;
  let serverVersion = 1;
  const sent: { id: string; description: string; descriptionVersion: number }[] = [];
  open('/projects/BLDR/issue/BLDR-1', {
    Issue: (variables) => {
      const id = (variables as { id: string }).id;
      if (id !== 'BLDR-1') return answerIssue(id)(variables);
      return Promise.resolve(Response.json({
        data: { issue: issue(id, { title: serverTitle, description: serverText, descriptionVersion: serverVersion }) },
      }));
    },
    ChangeIssueDescription: (variables) => {
      sent.push(variables as { id: string; description: string; descriptionVersion: number });
      return Promise.resolve(Response.json({
        errors: [{ message: 'Someone changed this description in the meantime.', extensions: { code: 'DESCRIPTION_CHANGED' } }],
      }));
    },
  });
  const opened = within(await panel());
  await opened.findByText('Original');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  expect(editor).toHaveProperty('value', original);

  serverTitle = 'Updated elsewhere';
  serverText = newer;
  serverVersion = 2;
  window.dispatchEvent(new Event('visibilitychange'));
  await opened.findByRole('heading', { name: 'Updated elsewhere' });
  expect(editor).toHaveProperty('value', original);
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('true');

  fireEvent.change(editor, { target: { value: edited } });
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('false');
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  await waitFor(() => {
    expect(sent).toEqual([{ id: 'BLDR-1', description: edited, descriptionVersion: 1 }]);
  });
  expect((await opened.findByRole('alert')).textContent).toContain('Someone changed this description in the meantime.');
  expect(editor).toHaveProperty('value', edited);

  fireEvent.click(opened.getByRole('button', { name: 'Cancel' }));
  await opened.findByText('Newer from elsewhere');
});

test('clears a draft when a refetch shows the server already saved the same text', async () => {
  const committedText = 'Server has it\n\n[unused]: https://example.com';
  let committed = false;
  open('/projects/BLDR/issue/BLDR-1', {
    Issue: (variables) => {
      const id = (variables as { id: string }).id;
      if (committed && id === 'BLDR-1') {
        return Promise.resolve(Response.json({ data: { issue: issue(id, { description: committedText, descriptionVersion: 2 }) } }));
      }
      return answerIssue(id)(variables);
    },
    ChangeIssueDescription: () => {
      committed = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    },
  });
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: committedText } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));

  const save = await opened.findByRole('button', { name: 'Save' });
  await waitFor(() => {
    expect(ariaDisabled(save)).toBe('true');
  });
  await waitFor(() => {
    expect(opened.queryByRole('alert')).toBeNull();
  });
  expect(editor).toHaveProperty('value', committedText);

  const expand = opened.getByRole('button', { name: 'Expand issue' });
  expand.focus();
  fireEvent.keyDown(expand, { key: 'Escape' });
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();

  fireEvent.click(await row(2));
  await panel('BLDR-2');
  fireEvent.click(await row(1));
  const back = within(await panel('BLDR-1'));
  await back.findByText('Server has it');
  expect(back.queryByRole('group', { name: 'Edit description' })).toBeNull();
});

test('rebases the editor on the fetched version after a lost-response save is reconciled', async () => {
  const committedText = 'Server has it\n\n[unused]: https://example.com';
  const nextText = 'Changed after refetch\n\n[unused]: https://example.com';
  const sent: { id: string; description: string; descriptionVersion: number }[] = [];
  let committed = false;
  open('/projects/BLDR/issue/BLDR-1', {
    Issue: (variables) => {
      const id = (variables as { id: string }).id;
      if (committed && id === 'BLDR-1') {
        return Promise.resolve(Response.json({ data: { issue: issue(id, { description: committedText, descriptionVersion: 2 }) } }));
      }
      return answerIssue(id)(variables);
    },
    ChangeIssueDescription: (variables) => {
      sent.push(variables as { id: string; description: string; descriptionVersion: number });
      if (sent.length === 1) {
        committed = true;
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      if ((variables as { descriptionVersion: number }).descriptionVersion !== 2) {
        return Promise.resolve(Response.json({
          errors: [{ message: 'Someone changed this description in the meantime.', extensions: { code: 'DESCRIPTION_CHANGED' } }],
        }));
      }
      return Promise.resolve(Response.json({
        data: { changeIssue: issue('BLDR-1', { description: nextText, descriptionVersion: 3 }) },
      }));
    },
  });
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: committedText } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  const save = await opened.findByRole('button', { name: 'Save' });
  await waitFor(() => {
    expect(ariaDisabled(save)).toBe('true');
  });
  await waitFor(() => {
    expect(opened.queryByRole('alert')).toBeNull();
  });

  fireEvent.change(editor, { target: { value: nextText } });
  expect(ariaDisabled(save)).toBe('false');
  fireEvent.click(save);
  await waitFor(() => {
    expect(sent[1]).toEqual({ id: 'BLDR-1', description: nextText, descriptionVersion: 2 });
  });
  await waitFor(() => {
    expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  });
  await opened.findByText('Changed after refetch');
});

test('returns focus to Add a description when the editor saves an emptied description', async () => {
  open('/projects/BLDR/issue/BLDR-1', {
    ChangeIssueDescription: () => Promise.resolve(saved('', 2)),
  });
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: '' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  const add = await opened.findByRole('button', { name: 'Add a description' });
  await waitFor(() => {
    expect(document.activeElement).toBe(add);
  });
});

test('keeps a draft across issues and panel/window switches, reopens the editor, and can save it unchanged', async () => {
  const draft = 'Changed\n\n[unused]: https://example.com';
  const sent: { id: string; description: string; descriptionVersion: number }[] = [];
  open('/projects/BLDR/issue/BLDR-1', {
    ChangeIssueDescription: (variables) => {
      sent.push(variables as { id: string; description: string; descriptionVersion: number });
      return Promise.resolve(saved(draft, 2));
    },
  });
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: draft } });

  fireEvent.click(await row(2));
  await panel('BLDR-2');
  await waitFor(() => {
    expect(screen.queryByRole('group', { name: 'Edit description' })).toBeNull();
  });
  fireEvent.click(await row(1));
  const returned = await editorIn(await panel());
  expect(returned).toHaveProperty('value', draft);

  fireEvent.click(within(await panel()).getByRole('button', { name: 'Expand issue' }));
  const openedWindow = within(await windowFor());
  const inWindow = await editorIn(await windowFor());
  expect(inWindow).toHaveProperty('value', draft);
  expect(screen.getAllByRole('textbox', { name: 'Description' })).toHaveLength(1);
  fireEvent.click(openedWindow.getByRole('button', { name: 'Back to panel' }));
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  const backInPanel = await editorIn(await panel());
  expect(backInPanel).toHaveProperty('value', draft);
  expect(screen.getAllByRole('textbox', { name: 'Description' })).toHaveLength(1);
  const saveButton = within(await panel()).getByRole('button', { name: 'Save' });
  expect(ariaDisabled(saveButton)).toBe('false');
  fireEvent.click(saveButton);
  await waitFor(() => {
    expect(sent).toEqual([{ id: 'BLDR-1', description: draft, descriptionVersion: 1 }]);
  });
  await waitFor(() => {
    expect(within(screen.getByRole('region', { name: 'Issue BLDR-1' })).queryByRole('group', { name: 'Edit description' })).toBeNull();
  });
});

test('does not offer editing in an archived project', async () => {
  open('/projects/BLDR/issue/BLDR-1', {}, '2027-01-31T12:00:00.000Z');
  const opened = within(await panel());
  await opened.findByText('Text');
  expect(opened.queryByRole('button', { name: 'Edit description' })).toBeNull();
  expect(opened.queryByRole('button', { name: 'Add a description' })).toBeNull();
});

test('keeps the text and disables Save when the connection is lost, then recovers through the strip', async () => {
  let offline = false;
  const answers: Answers = {
    Issue: (variables) => {
      if (offline) return Promise.reject(new TypeError('Failed to fetch'));
      return answerIssue((variables as { id: string }).id)(variables);
    },
    ChangeIssueDescription: () => {
      offline = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    },
  };
  open('/projects/BLDR/issue/BLDR-1', answers);
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: 'Unsaved while offline' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));

  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
  expect(editor).toHaveProperty('value', 'Unsaved while offline');
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('true');

  offline = false;
  fireEvent.click(retry);
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('false');
  expect(editor).toHaveProperty('value', 'Unsaved while offline');
});

test('keeps the large window open on Escape while the editor has changed, and goes back to the panel when closed', async () => {
  open('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = within(await windowFor());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await windowFor());
  fireEvent.change(editor, { target: { value: 'Window draft' } });
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();

  const close = opened.getByRole('button', { name: 'Close issue' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.getByRole('group', { name: 'Edit description' })).toBeDefined();

  fireEvent.click(opened.getByRole('button', { name: 'Cancel' }));
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
  pressEscape((await windowFor()) as HTMLDialogElement);
  await waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  await panel('BLDR-1');
});

test('closes the large window editor on Escape from outside while unchanged, without collapsing the window', async () => {
  open('/projects/BLDR/issue/BLDR-1?expanded=true');
  const opened = within(await windowFor());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  await editorIn(await windowFor());
  const close = opened.getByRole('button', { name: 'Close issue' });
  close.focus();
  fireEvent.keyDown(close, { key: 'Escape' });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(opened.queryByRole('group', { name: 'Edit description' })).toBeNull();
  expect(document.activeElement).toBe(opened.getByRole('button', { name: 'Edit description' }));
});

test('focuses the panel details when the editor closes and the trigger is not shown', async () => {
  let offline = false;
  const answers: Answers = {
    Issue: (variables) => {
      if (offline) return Promise.reject(new TypeError('Failed to fetch'));
      return answerIssue((variables as { id: string }).id)(variables);
    },
    ChangeIssueDescription: () => {
      offline = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    },
  };
  open('/projects/BLDR/issue/BLDR-1', answers);
  const opened = within(await panel());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await panel());
  fireEvent.change(editor, { target: { value: 'Offline' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  await screen.findByRole('button', { name: 'Try again' });
  expect(opened.queryByRole('button', { name: 'Edit description' })).toBeNull();
  fireEvent.click(opened.getByRole('button', { name: 'Cancel' }));
  const details = opened.getByRole('group', { name: 'Details' });
  await waitFor(() => {
    expect(document.activeElement).toBe(details);
  });
  expect(screen.getByRole('region', { name: 'Issue BLDR-1' })).toBeDefined();
});

test('focuses the large window details when the editor closes and the trigger is not shown', async () => {
  let offline = false;
  const answers: Answers = {
    Issue: (variables) => {
      if (offline) return Promise.reject(new TypeError('Failed to fetch'));
      return answerIssue((variables as { id: string }).id)(variables);
    },
    ChangeIssueDescription: () => {
      offline = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    },
  };
  open('/projects/BLDR/issue/BLDR-1?expanded=true', answers);
  const opened = within(await windowFor());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await windowFor());
  fireEvent.change(editor, { target: { value: 'Offline' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));
  await opened.findByRole('button', { name: 'Try again' });
  expect(opened.queryByRole('button', { name: 'Edit description' })).toBeNull();
  fireEvent.click(opened.getByRole('button', { name: 'Cancel' }));
  const details = opened.getByRole('group', { name: 'Details' });
  await waitFor(() => {
    expect(document.activeElement).toBe(details);
  });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBeDefined();
});

test('keeps the connection strip visible and usable inside the large window when saving is unreachable', async () => {
  let offline = false;
  const answers: Answers = {
    Issue: (variables) => {
      if (offline) return Promise.reject(new TypeError('Failed to fetch'));
      return answerIssue((variables as { id: string }).id)(variables);
    },
    ChangeIssueDescription: () => {
      offline = true;
      return Promise.reject(new TypeError('Failed to fetch'));
    },
  };
  open('/projects/BLDR/issue/BLDR-1?expanded=true', answers);
  const opened = within(await windowFor());
  await opened.findByText('Text');
  fireEvent.click(opened.getByRole('button', { name: 'Edit description' }));
  const editor = await editorIn(await windowFor());
  fireEvent.change(editor, { target: { value: 'Unsaved in window' } });
  fireEvent.click(opened.getByRole('button', { name: 'Save' }));

  const retry = await opened.findByRole('button', { name: 'Try again' });
  expect(screen.getAllByRole('button', { name: 'Try again' })).toEqual([retry]);
  expect(editor).toHaveProperty('value', 'Unsaved in window');
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('true');

  offline = false;
  fireEvent.click(retry);
  await waitFor(() => {
    expect(opened.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
  expect(screen.getByRole('dialog', { name: 'Issue BLDR-1' })).toBeDefined();
  expect(ariaDisabled(opened.getByRole('button', { name: 'Save' }))).toBe('false');
  expect(editor).toHaveProperty('value', 'Unsaved in window');
});
