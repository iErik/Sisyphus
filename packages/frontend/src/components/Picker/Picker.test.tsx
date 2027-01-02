import { cleanup, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Picker, type PickerOption } from './Picker.tsx';

const STATUSES: PickerOption[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'todo', label: 'To do' },
  { value: 'doing', label: 'In progress' },
  { value: 'done', label: 'Done' },
];

const PEOPLE: PickerOption<string | null>[] = [
  { value: 'ada@example.com', label: 'Ada', detail: 'ada@example.com', note: 'You' },
  { value: 'ada@other.example', label: 'Ada', detail: 'ada@other.example', keywords: ['second ada'] },
  { value: null, label: 'No assignee' },
];

const scrollIntoView = vi.fn();

beforeEach(() => {
  // jsdom has no layout.
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(cleanup);

interface OpenProps {
  options?: readonly PickerOption<string | null>[];
  value?: string | null;
  label?: string;
  subject?: string;
  shortcut?: string;
  noMatchMessage?: (search: string) => string;
}

function open({
  options = STATUSES,
  value = 'doing',
  label = 'Change status',
  subject = 'status',
  shortcut = 'S',
  noMatchMessage,
}: OpenProps = {}) {
  const onChoose = vi.fn();
  render(
    <Picker
      label={label}
      subject={subject}
      options={options}
      value={value}
      onChoose={onChoose}
      shortcut={shortcut}
      noMatchMessage={noMatchMessage}
      trigger={<button type="button">Open picker</button>}
    />,
  );
  const trigger = screen.getByRole('button', { name: 'Open picker' });
  trigger.focus();
  fireEvent.click(trigger);
  return { onChoose, trigger };
}

const field = (name = 'Change status') => screen.getByRole<HTMLInputElement>('combobox', { name });
const listOptions = () => screen.queryAllByRole('option');
const focusedOption = (searchField: HTMLElement = field()) =>
  document.getElementById(searchField.getAttribute('aria-activedescendant') ?? '') ?? undefined;
const press = (target: HTMLElement, ...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(target, { key });
};
const selectedOptions = () => listOptions().filter((option) => option.getAttribute('aria-selected') === 'true');

test('opens with the search field focused, marks the current choice and the focused option separately', () => {
  open();
  const searchField = field();
  expect(document.activeElement).toBe(searchField);
  expect(screen.getByRole('listbox', { name: 'Change status' })).toBeTruthy();
  expect(listOptions().map((option) => option.textContent)).toEqual(['Backlog', 'To do', 'In progress', 'Done']);
  expect(screen.getByText('S')).toBeTruthy();

  expect(selectedOptions()).toHaveLength(1);
  const selected = screen.getByRole('option', { name: 'In progress' });
  expect(selected.getAttribute('aria-selected')).toBe('true');
  expect(screen.getByRole('option', { name: 'To do' }).getAttribute('aria-selected')).toBe('false');

  // The first focused option is the selected one, and screen readers hear it through the field.
  expect(focusedOption()).toBe(selected);
  expect(searchField.getAttribute('aria-activedescendant')).toBe(selected.id);

  // Moving the focus leaves the selection where it is.
  press(searchField, 'ArrowDown');
  const focused = focusedOption();
  expect(focused?.textContent).toBe('Done');
  expect(focused?.getAttribute('aria-selected')).toBe('false');
  expect(selectedOptions()).toEqual([selected]);
  expect(searchField.getAttribute('aria-activedescendant')).toBe(focused?.id);
  expect(document.activeElement).toBe(searchField);
});

test('scrolls the focused option into view when opening and moving between options', async () => {
  open();
  const selected = screen.getByRole('option', { name: 'In progress' });
  await waitFor(() => {
    expect(scrollIntoView.mock.contexts).toContain(selected);
  });
  press(field(), 'ArrowDown');
  await waitFor(() => {
    expect(scrollIntoView.mock.contexts.at(-1)).toBe(screen.getByRole('option', { name: 'Done' }));
  });
});

test('moves with arrow keys around the ends, and chooses with Enter', async () => {
  const { onChoose, trigger } = open();
  const searchField = field();
  expect(focusedOption()?.textContent).toBe('In progress');
  press(searchField, 'ArrowDown', 'ArrowDown');
  expect(focusedOption()?.textContent).toBe('Backlog');
  press(searchField, 'ArrowUp');
  expect(focusedOption()?.textContent).toBe('Done');
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('done');
  expect(screen.queryByRole('combobox')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(trigger);
  });
});

test('choosing the current value closes without calling onChoose', async () => {
  const { onChoose, trigger } = open();
  press(field(), 'Enter');
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.queryByRole('combobox')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(trigger);
  });
});

test('filters by label and starts at the first match after searching', () => {
  const { onChoose } = open({ value: 'todo' });
  const searchField = field();
  press(searchField, 'ArrowUp');
  expect(focusedOption()?.textContent).toBe('Backlog');
  fireEvent.change(searchField, { target: { value: '  IN ' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['In progress']);
  expect(focusedOption()?.textContent).toBe('In progress');
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('doing');
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  expect(field().value).toBe('');
  expect(focusedOption()?.textContent).toBe('To do');
});

test('searches people by detail and keywords, and shows what tells two people apart', () => {
  const { onChoose } = open({ options: PEOPLE, value: 'ada@example.com', label: 'Assign to', subject: 'person' });
  const searchField = field('Assign to');
  expect(listOptions().map((option) => option.textContent)).toEqual([
    'Adaada@example.comYou',
    'Adaada@other.example',
    'No assignee',
  ]);
  const first = screen.getByRole('option', { name: /ada@example\.com/ });
  expect(within(first).getByText('You')).toBeTruthy();
  fireEvent.change(searchField, { target: { value: 'you' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['Adaada@example.comYou']);
  fireEvent.change(searchField, { target: { value: 'other' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['Adaada@other.example']);
  fireEvent.change(searchField, { target: { value: 'second' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['Adaada@other.example']);
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('ada@other.example');
});

test('can give an option a fuller name for screen readers', () => {
  open({
    options: [{ value: 'high', label: 'High', accessibleName: 'High priority' }],
    value: 'high',
    label: 'Change priority',
    subject: 'priority',
  });
  const option = screen.getByRole('option', { name: 'High priority' });
  expect(option.textContent).toBe('High');
});

test('searches a fuller accessible name as well as the visible label', () => {
  open({
    options: [
      { value: 'urgent', label: 'Urgent', accessibleName: 'Urgent' },
      { value: 'high', label: 'High', accessibleName: 'High priority' },
      { value: 'medium', label: 'Medium', accessibleName: 'Medium priority' },
      { value: 'low', label: 'Low', accessibleName: 'Low priority' },
      { value: 'none', label: 'No priority', accessibleName: 'No priority' },
    ],
    value: 'high',
    label: 'Change priority',
    subject: 'priority',
  });
  fireEvent.change(field('Change priority'), { target: { value: 'priority' } });
  expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['High', 'Medium', 'Low', 'No priority']);
});

test('shows an option’s icon without adding it to its accessible name', () => {
  const options = [
    { value: 'alpha', label: 'Alpha', icon: <span aria-hidden="true">◆</span> },
    { value: 'beta', label: 'Beta' },
  ];
  open({ options, value: 'alpha' });
  const alpha = screen.getByRole('option', { name: 'Alpha' });
  expect(within(alpha).getByText('◆')).toBeTruthy();
});

test('says when nothing matches, announces it, and Enter then does nothing', () => {
  const { onChoose } = open();
  const searchField = field();
  fireEvent.change(searchField, { target: { value: 'Paused' } });
  expect(screen.getByRole('status').textContent).toBe('No status matches “Paused”.');
  expect(listOptions()).toEqual([]);
  expect(searchField.getAttribute('aria-expanded')).toBe('false');
  expect(searchField.getAttribute('aria-activedescendant')).toBeNull();
  press(searchField, 'Enter');
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox')).toBeTruthy();
  // Opens again with the full list and the current choice focused.
  press(searchField, 'Escape');
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  expect(field().value).toBe('');
  expect(focusedOption()?.textContent).toBe('In progress');
});

test('uses a custom message when nothing matches', () => {
  open({ noMatchMessage: (search) => `Nothing like “${search}” here.` });
  fireEvent.change(field(), { target: { value: 'Paused' } });
  expect(screen.getByRole('status').textContent).toBe('Nothing like “Paused” here.');
});

test('says when there are no options, announces it, and Enter then does nothing', () => {
  const { onChoose } = open({ options: [] });
  const searchField = field();
  expect(screen.getByRole('status').textContent).toBe('No status to choose.');
  expect(listOptions()).toEqual([]);
  expect(searchField.getAttribute('aria-expanded')).toBe('false');
  press(searchField, 'Enter');
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox')).toBeTruthy();
  press(searchField, 'Escape');
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('Escape closes only the picker and leaves other Escape listeners alone', async () => {
  const onEscape = vi.fn();
  document.addEventListener('keydown', onEscape);
  try {
    const { trigger } = open();
    press(field(), 'Escape');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(document.activeElement).toBe(trigger);
    });
  } finally {
    document.removeEventListener('keydown', onEscape);
  }
});

test('chooses with the mouse and moves the focused option on hover', async () => {
  const { onChoose, trigger } = open();
  const todo = screen.getByRole('option', { name: 'To do' });
  fireEvent.pointerMove(todo);
  expect(focusedOption()).toBe(todo);
  fireEvent.mouseDown(todo);
  fireEvent.click(todo);
  expect(onChoose).toHaveBeenCalledWith('todo');
  expect(screen.queryByRole('combobox')).toBeNull();
  await waitFor(() => {
    expect(document.activeElement).toBe(trigger);
  });
});

test('leaves the focus on what someone clicks outside, or moves it on with Tab', async () => {
  render(
    <>
      <button type="button">Outside</button>
      <Picker
        label="Change status"
        subject="status"
        options={STATUSES}
        value="doing"
        onChoose={() => undefined}
        trigger={<button type="button">Open picker</button>}
      />
    </>,
  );
  const trigger = screen.getByRole('button', { name: 'Open picker' });
  const outside = screen.getByRole('button', { name: 'Outside' });

  trigger.focus();
  fireEvent.click(trigger);
  outside.focus();
  fireEvent.pointerDown(outside);
  await waitFor(() => {
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  expect(document.activeElement).toBe(outside);

  fireEvent.click(trigger);
  press(field(), 'Tab');
  outside.focus();
  await waitFor(() => {
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  expect(document.activeElement).toBe(outside);
});

test('leaves the keys alone while someone composes a word', () => {
  const { onChoose } = open();
  const searchField = field();
  fireEvent.keyDown(searchField, { key: 'ArrowDown', isComposing: true });
  expect(focusedOption()?.textContent).toBe('In progress');
  fireEvent.keyDown(searchField, { key: 'Enter', isComposing: true });
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox')).toBeTruthy();
});

test('opens inside a dialog and keeps Escape from cancelling it', () => {
  const onDialogKeyDown = vi.fn();
  const onCancel = vi.fn();
  const onChoose = vi.fn();
  render(
    <dialog open aria-label="Issue SIS-1" onKeyDown={onDialogKeyDown} onCancel={onCancel}>
      <Picker
        label="Change status"
        subject="status"
        options={STATUSES}
        value="doing"
        onChoose={onChoose}
        trigger={<button type="button">Open picker</button>}
      />
    </dialog>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  const dialog = screen.getByRole('dialog', { name: 'Issue SIS-1' });
  expect(dialog.contains(field())).toBe(true);
  expect(dialog.contains(screen.getByRole('listbox', { name: 'Change status' }))).toBe(true);
  const event = createEvent.keyDown(field(), { key: 'Escape' });
  fireEvent(field(), event);
  expect(event.defaultPrevented).toBe(true);
  expect(onDialogKeyDown).not.toHaveBeenCalled();
  expect(onCancel).not.toHaveBeenCalled();
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(dialog.contains(screen.getByRole('button', { name: 'Open picker' }))).toBe(true);
});
