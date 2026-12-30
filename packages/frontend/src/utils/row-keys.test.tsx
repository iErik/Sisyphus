import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ROW_PROPS, useRowKeys } from './row-keys.ts';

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
