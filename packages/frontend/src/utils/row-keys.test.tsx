import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { COLUMN_PROPS, isFree, ROW_PROPS, useRowKeys } from './row-keys.ts';

const scrollIntoView = vi.fn();

beforeEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
  cleanup();
  scrollIntoView.mockReset();
});

/** What the second row says, with the button in it. */
const TWO = 'TwoInside two';

function List({ children }: { children?: ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null);
  useRowKeys(listRef);
  return (
    <>
      <button type="button">Above</button>
      <div ref={listRef}>
        <p {...ROW_PROPS}>One</p>
        <p {...ROW_PROPS}>
          Two<button type="button">Inside two</button>
        </p>
        <button type="button">Heading</button>
        <p {...ROW_PROPS}>Three</p>
      </div>
      {children}
    </>
  );
}

/** Presses a key where the focus is, and gives whether the browser still does what it usually does. */
const press = (key: string, options = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...options });
const focused = () => (document.activeElement === document.body ? undefined : document.activeElement?.textContent);
const focus = (name: string) => {
  screen.getByText(name).focus();
};

test.each([['ArrowDown', 'ArrowUp'], ['j', 'k'], ['J', 'K']])('moves the focus with %s and %s', (down, up) => {
  render(<List />);
  const seen = [down, down, down, up, up].map((key) => {
    expect(press(key)).toBe(false);
    return focused();
  });
  expect(seen).toEqual(['One', TWO, 'Three', TWO, 'One']);
  expect(scrollIntoView).toHaveBeenCalledTimes(5);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
});

test('starts from whatever has the focus', () => {
  render(
    <List>
      <button type="button">Below</button>
    </List>,
  );
  for (const [from, key, to] of [
    ['Heading', 'j', 'Three'],
    ['Heading', 'k', TWO],
    ['Above', 'j', 'One'],
    ['Below', 'j', 'One'],
    ['Below', 'k', 'Below'],
    ['Inside two', 'j', 'Three'],
    ['Inside two', 'k', 'One'],
  ] as const) {
    focus(from);
    press(key);
    expect(focused()).toBe(to);
  }
});

test('leaves the keys to the browser where there’s no other row', () => {
  render(<List />);
  expect(press('ArrowUp')).toBe(true);
  expect(focused()).toBeUndefined();
  focus('Three');
  expect(press('ArrowDown')).toBe(true);
  expect(focused()).toBe('Three');
});

test.each(['ctrlKey', 'metaKey', 'altKey', 'shiftKey', 'isComposing'])('ignores the keys with %s', (option) => {
  render(<List />);
  expect(press('j', { [option]: true })).toBe(true);
  expect(focused()).toBeUndefined();
});

test.each([
  ['a field', <input key="1" data-testid="other" />],
  ['a text area', <textarea key="1" data-testid="other" />],
  ['an editor', <div key="1" contentEditable suppressContentEditableWarning tabIndex={0} data-testid="other" />],
  ['a toolbar', <div key="1" role="toolbar"><button type="button" data-testid="other">Bold</button></div>],
  ['something that uses the keys', <div key="1" tabIndex={0} data-testid="other" onKeyDown={(event) => { event.preventDefault(); }} />],
])('ignores the keys in %s', (_, other) => {
  render(<List>{other}</List>);
  const element = screen.getByTestId('other');
  element.focus();
  press('j');
  press('ArrowUp');
  expect(document.activeElement).toBe(element);
});

test.each([
  ['window', <dialog key="1" open />],
  ['menu', <div key="1" role="menu" />],
  ['project menu', <div key="1" role="dialog" />],
])('ignores the keys while a %s is open', (_, other) => {
  const { rerender } = render(<List>{other}</List>);
  expect(press('j')).toBe(true);
  expect(focused()).toBeUndefined();
  rerender(<List />);
  press('j');
  expect(focused()).toBe('One');
});

/** Four columns, of which the second is empty. Each card has the height on the screen of its middle. */
function Columns({ open }: { open?: string }) {
  const listRef = useRef<HTMLDivElement>(null);
  useRowKeys(listRef);
  const card = (name: string, middle: number) => (
    <p
      {...ROW_PROPS}
      aria-current={name === open || undefined}
      ref={(element) => {
        if (element) element.getBoundingClientRect = () => new DOMRect(0, middle - 10, 100, 20);
      }}
    >
      {name}
    </p>
  );
  return (
    <div ref={listRef}>
      <button type="button">Outside</button>
      <div {...COLUMN_PROPS}>{card('A1', 10)}{card('A2', 60)}{card('A3', 200)}</div>
      <div {...COLUMN_PROPS}><button type="button">Empty</button></div>
      <div {...COLUMN_PROPS}>{card('C1', 30)}{card('C2', 90)}<button type="button">More</button></div>
      <div {...COLUMN_PROPS}>{card('D1', 0)}</div>
    </div>
  );
}

test.each([
  // Up and down stay in the column.
  ['A1', 'j', 'A2'],
  ['A3', 'ArrowDown', 'A3'],
  ['C1', 'k', 'C1'],
  ['More', 'ArrowUp', 'C2'],
  ['More', 'j', 'More'],
  ['Outside', 'j', 'A1'],
  // Left and right skip empty columns, and stop at the last one.
  ['A1', 'ArrowRight', 'C1'],
  ['A2', 'ArrowRight', 'C1'],
  ['A3', 'ArrowRight', 'C2'],
  ['C2', 'ArrowRight', 'D1'],
  ['C2', 'ArrowLeft', 'A2'],
  ['D1', 'ArrowLeft', 'C1'],
  ['D1', 'ArrowRight', 'D1'],
  ['A1', 'ArrowLeft', 'A1'],
  ['Empty', 'ArrowLeft', 'A1'],
  ['Outside', 'ArrowRight', 'Outside'],
])('moves between columns: from %s with %s to %s', (from, key, to) => {
  render(<Columns />);
  focus(from);
  // A key that leads nowhere stays with the browser.
  expect(press(key)).toBe(from === to);
  expect(focused()).toBe(to);
});

test('starts at the open row, but not with left and right', () => {
  render(<Columns open="C1" />);
  expect(press('ArrowRight')).toBe(true);
  expect(focused()).toBeUndefined();
  press('j');
  expect(focused()).toBe('C2');
});

test.each(['j', 'k'])('goes to the open row with %s if it’s alone in its column', (key) => {
  render(<Columns open="D1" />);
  expect(press(key)).toBe(false);
  expect(focused()).toBe('D1');
  press('ArrowLeft');
  expect(focused()).toBe('C1');
  // From inside the columns, the open one no longer matters.
  focus('C2');
  expect(press('j')).toBe(true);
  expect(focused()).toBe('C2');
});

function MoreList({ onMore }: { onMore: (statusId: string, row: Element) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  useRowKeys(listRef, onMore);
  return (
    <div ref={listRef}>
      <p {...ROW_PROPS} data-more-after="todo">One</p>
      <p {...ROW_PROPS}>Next group</p>
    </div>
  );
}

test('asks to load more instead of moving down from a row with more after it', () => {
  const onMore = vi.fn();
  render(<MoreList onMore={onMore} />);
  const one = screen.getByText('One');
  focus('One');
  expect(press('j')).toBe(false);
  expect(focused()).toBe('One');
  expect(onMore).toHaveBeenCalledTimes(1);
  expect(onMore.mock.calls[0]?.[0]).toBe('todo');
  expect(onMore.mock.calls[0]?.[1]).toBe(one);
  expect(press('ArrowDown')).toBe(false);
  expect(onMore).toHaveBeenCalledTimes(2);
  // Up and sideways aren't touched.
  expect(press('k')).toBe(true);
  expect(press('ArrowRight')).toBe(true);
  expect(onMore).toHaveBeenCalledTimes(2);
});

test('lets issue keys through inside the large issue window, but not other windows', () => {
  const key = new KeyboardEvent('keydown', { key: '.' });
  const issueWindow = Object.assign(document.createElement('dialog'), { open: true });
  issueWindow.setAttribute('data-issue-window', '');
  document.body.append(issueWindow);
  expect([isFree(key), isFree(key, { allowIssueWindow: true })]).toEqual([false, true]);
  const smallWindow = Object.assign(document.createElement('dialog'), { open: true });
  document.body.append(smallWindow);
  expect(isFree(key, { allowIssueWindow: true })).toBe(false);
  issueWindow.remove();
  smallWindow.remove();
});
