import { act, cleanup, fireEvent, render as renderAlone, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Tooltip, TooltipGroup } from './Tooltip.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const render = (element: ReactElement) => renderAlone(element, { wrapper: TooltipGroup });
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

test('leaves another tooltip open, and keeps its delay, while it isn’t needed', () => {
  let isNeeded = false;
  render(
    <>
      <Tooltip text="Draft"><button>D</button></Tooltip>
      <Tooltip text="To do" isNeeded={() => isNeeded}><button>T</button></Tooltip>
    </>,
  );
  const draft = screen.getByRole('button', { name: 'D' });
  const todo = screen.getByRole('button', { name: 'T' });
  act(() => {
    draft.focus();
  });
  fireEvent.pointerMove(todo);
  wait(500);
  expect(tooltip()).toBe('Draft');
  act(() => {
    draft.blur();
  });
  act(() => {
    todo.focus();
  });
  wait(500);
  expect(tooltip()).toBeUndefined();
  isNeeded = true;
  fireEvent.pointerMove(todo);
  wait(300);
  expect(tooltip()).toBeUndefined();
  wait(200);
  expect(tooltip()).toBe('To do');
});

test('opens at once while another one is open', () => {
  render(
    <>
      <Tooltip text="Draft"><button>D</button></Tooltip>
      <Tooltip text="To do"><button>T</button></Tooltip>
    </>,
  );
  fireEvent.pointerMove(screen.getByRole('button', { name: 'D' }));
  wait(500);
  fireEvent.pointerMove(screen.getByRole('button', { name: 'T' }));
  expect(tooltip()).toBe('To do');
});
