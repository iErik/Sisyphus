import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

beforeEach(() => {
  // jsdom has no layout.
  Element.prototype.scrollIntoView = vi.fn();
});

afterEach(cleanup);

interface OpenProps {
  options?: readonly PickerOption<string | null>[];
  value?: string | null;
  label?: string;
  subject?: string;
  shortcut?: string;
}

function open({ options = STATUSES, value = 'doing', label = 'Change status', subject = 'status', shortcut = 'S' }: OpenProps = {}) {
  const onChoose = vi.fn();
  render(
    <Picker
      label={label}
      subject={subject}
      options={options}
      value={value}
      onChoose={onChoose}
      shortcut={shortcut}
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
const currentOption = (searchField: HTMLElement = field()) =>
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
  expect(screen.getByText('S', { selector: 'kbd' })).toBeTruthy();

  // The current choice has a check mark and bold text, not just a color.
  expect(selectedOptions()).toHaveLength(1);
  const selected = screen.getByRole('option', { name: 'In progress' });
  expect(selected.getAttribute('aria-selected')).toBe('true');
  expect(selected.className).toContain('font-semibold');
  expect(selected.querySelector('svg')).not.toBeNull();
  expect(screen.getByRole('option', { name: 'To do' }).querySelector('svg')).toBeNull();

  // The first focused option is the current one, and it has an outline.
  expect(currentOption()).toBe(selected);
  expect(selected.className).toContain('outline-2');

  // Moving the focus leaves the selection where it is.
  press(searchField, 'ArrowDown');
  const focused = currentOption();
  expect(focused?.textContent).toBe('Done');
  expect(focused?.getAttribute('aria-selected')).toBe('false');
  expect(focused?.className).toContain('outline-2');
  expect(selectedOptions()).toEqual([selected]);
  expect(searchField.getAttribute('aria-activedescendant')).toBe(focused?.id);
  // Focus stays in the field, where screen readers follow the active option.
  expect(document.activeElement).toBe(searchField);
});

test('moves with arrow keys around the ends, and chooses with Enter', () => {
  const { onChoose, trigger } = open();
  const searchField = field();
  expect(currentOption()?.textContent).toBe('In progress');
  press(searchField, 'ArrowDown', 'ArrowDown');
  expect(currentOption()?.textContent).toBe('Backlog');
  press(searchField, 'ArrowUp');
  expect(currentOption()?.textContent).toBe('Done');
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('done');
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('filters by label, detail and keywords, and starts at the first match after searching', () => {
  const { onChoose } = open();
  const searchField = field();
  press(searchField, 'ArrowUp', 'ArrowUp');
  expect(currentOption()?.textContent).toBe('Backlog');
  fireEvent.change(searchField, { target: { value: '  IN ' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['In progress']);
  expect(currentOption()?.textContent).toBe('In progress');
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('doing');
  expect(screen.queryByRole('combobox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  expect(field().value).toBe('');
});

test('searches people by detail and keywords, and shows what tells two people apart', () => {
  const { onChoose } = open({ options: PEOPLE, value: 'ada@example.com', label: 'Assign to', subject: 'person' });
  const searchField = field('Assign to');
  expect(listOptions().map((option) => option.textContent)).toEqual([
    'Adaada@example.comYou',
    'Adaada@other.example',
    'No assignee',
  ]);
  fireEvent.change(searchField, { target: { value: 'other' } });
  expect(listOptions().map((option) => option.textContent)).toEqual(['Adaada@other.example']);
  press(searchField, 'Enter');
  expect(onChoose).toHaveBeenCalledWith('ada@other.example');
});

test('says when nothing matches, and Enter then does nothing', () => {
  const { onChoose } = open();
  const searchField = field();
  fireEvent.change(searchField, { target: { value: 'Paused' } });
  screen.getByText('No status matches “Paused”.');
  expect(listOptions()).toEqual([]);
  expect(searchField.getAttribute('aria-expanded')).toBe('false');
  expect(searchField.getAttribute('aria-activedescendant')).toBeNull();
  press(searchField, 'Enter');
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox')).toBeTruthy();
  expect(screen.queryByText('No status matches “Paused”.')).toBeTruthy();
  // Opens again with the full list and the current choice focused.
  press(searchField, 'Escape');
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  expect(field().value).toBe('');
  expect(currentOption()?.textContent).toBe('In progress');
});

test('Escape closes only the picker and leaves other Escape listeners alone', () => {
  const onEscape = vi.fn();
  document.addEventListener('keydown', onEscape);
  try {
    const { trigger } = open();
    press(field(), 'Escape');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(onEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
  } finally {
    document.removeEventListener('keydown', onEscape);
  }
});

test('chooses with the mouse and moves the focused option on hover', () => {
  const { onChoose, trigger } = open();
  const todo = screen.getByRole('option', { name: 'To do' });
  fireEvent.pointerMove(todo);
  expect(currentOption()).toBe(todo);
  expect(todo.className).toContain('outline-2');
  fireEvent.mouseDown(todo);
  fireEvent.click(todo);
  expect(onChoose).toHaveBeenCalledWith('todo');
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('leaves the keys alone while someone composes a word', () => {
  const { onChoose } = open();
  const searchField = field();
  fireEvent.keyDown(searchField, { key: 'ArrowDown', isComposing: true });
  expect(currentOption()?.textContent).toBe('In progress');
  fireEvent.keyDown(searchField, { key: 'Enter', isComposing: true });
  expect(onChoose).not.toHaveBeenCalled();
  expect(screen.getByRole('combobox')).toBeTruthy();
});

test('opens inside a dialog, so a large window never covers it', () => {
  render(
    <dialog open>
      <Picker
        label="Change status"
        subject="status"
        options={STATUSES}
        value="doing"
        onChoose={() => undefined}
        trigger={<button type="button">Open picker</button>}
      />
    </dialog>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open picker' }));
  const dialog = document.querySelector('dialog');
  expect(dialog?.contains(field())).toBe(true);
  expect(dialog?.contains(screen.getByRole('listbox', { name: 'Change status' }))).toBe(true);
});
