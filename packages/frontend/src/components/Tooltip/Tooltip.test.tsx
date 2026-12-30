import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Tooltip } from './Tooltip.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const wait = (milliseconds: number) => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};
const tooltip = () => screen.queryByRole('tooltip')?.textContent;

test('opens shortly after someone points at the element, and closes with Escape', () => {
  render(<Tooltip text="Draft"><button>D</button></Tooltip>);
  fireEvent.pointerMove(screen.getByRole('button'));
  wait(300);
  expect(tooltip()).toBeUndefined();
  wait(200);
  expect(tooltip()).toBe('Draft');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(tooltip()).toBeUndefined();
});

test('opens at once with the keyboard focus, and describes the element', () => {
  render(<Tooltip text="Draft"><button>D</button></Tooltip>);
  const button = screen.getByRole('button');
  act(() => {
    button.focus();
  });
  expect(tooltip()).toBe('Draft');
  expect(button.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
  act(() => {
    button.blur();
  });
  expect(tooltip()).toBeUndefined();
});

test('opens inside the window that the element is in', () => {
  render(<dialog open><Tooltip text="Draft"><button>D</button></Tooltip></dialog>);
  act(() => {
    screen.getByRole('button').focus();
  });
  expect(screen.getByRole('dialog').contains(screen.getByRole('tooltip'))).toBe(true);
});

test('asks each time whether it’s needed', () => {
  let isNeeded = false;
  render(<Tooltip text="Draft" isNeeded={() => isNeeded}><button>D</button></Tooltip>);
  const button = screen.getByRole('button');
  fireEvent.pointerMove(button);
  wait(500);
  expect(tooltip()).toBeUndefined();
  fireEvent.pointerLeave(button);
  isNeeded = true;
  fireEvent.pointerMove(button);
  wait(500);
  expect(tooltip()).toBe('Draft');
});
