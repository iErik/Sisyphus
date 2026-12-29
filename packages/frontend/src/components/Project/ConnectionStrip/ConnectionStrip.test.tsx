import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ConnectionStrip } from './ConnectionStrip.tsx';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (milliseconds: number) => {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
};
const wait = (seconds: number) => {
  for (let second = 0; second < seconds; second += 1) pass(1000);
};

test('counts down to the next try, and starts over if that fails at once', () => {
  const onTry = vi.fn();
  render(<ConnectionStrip isTrying={false} onTry={onTry} />);
  screen.getByText('Next try in 10 seconds.');
  wait(9);
  screen.getByText('Next try in 1 second.');
  expect(onTry).not.toHaveBeenCalled();
  wait(1);
  expect(onTry).toHaveBeenCalledOnce();
  screen.getByText('Next try in 10 seconds.');
  wait(10);
  expect(onTry).toHaveBeenCalledTimes(2);
});

test('keeps counting when the page renders again', () => {
  const onTry = vi.fn();
  const { rerender } = render(<ConnectionStrip isTrying={false} onTry={() => undefined} />);
  for (let half = 0; half < 20; half += 1) {
    pass(500);
    rerender(<ConnectionStrip isTrying={false} onTry={() => { onTry(half); }} />);
  }
  expect(onTry).toHaveBeenCalledOnce();
});

test('starts no second try while one is running', () => {
  const onTry = vi.fn();
  const { rerender } = render(<ConnectionStrip isTrying onTry={onTry} />);
  screen.getByText('Trying again…');
  wait(20);
  const button = screen.getByRole('button', { name: 'Try again' });
  fireEvent.click(button);
  expect(onTry).not.toHaveBeenCalled();
  rerender(<ConnectionStrip isTrying={false} onTry={onTry} />);
  fireEvent.click(button);
  expect(onTry).toHaveBeenCalledOnce();
});

test('announces the message, but not the countdown', () => {
  render(<ConnectionStrip isTrying={false} onTry={vi.fn()} />);
  expect(screen.getByRole('alert').textContent).toBe('Can’t reach the server Check that it’s running.');
});
