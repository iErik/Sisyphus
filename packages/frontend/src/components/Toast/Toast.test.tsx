import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Toast } from './Toast.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test('announces a success, with room for an action button', () => {
  render(<Toast message="Link copied"><button type="button">Open</button></Toast>);
  const status = screen.getByRole('status');
  expect([status.textContent, status.getAttribute('aria-live')]).toEqual(['Link copiedOpen', 'polite']);
  screen.getByRole('button', { name: 'Open' });
});

test('uses an error look and announces an error right away', () => {
  render(<Toast message="Couldn’t copy the link." tone="error" />);
  const alert = screen.getByRole('alert');
  expect([alert.getAttribute('aria-live'), alert.className.includes('text-danger')]).toEqual(['assertive', true]);
});

test('goes away after four seconds, unless unmounted first', () => {
  vi.useFakeTimers();
  const onDone = vi.fn();
  const { unmount } = render(<Toast message="Link copied" onDone={onDone} />);
  act(() => { vi.advanceTimersByTime(3999); });
  expect(onDone).not.toHaveBeenCalled();
  unmount();
  const next = vi.fn();
  const { unmount: stop } = render(<Toast message="Link copied" onDone={next} />);
  act(() => { vi.advanceTimersByTime(4000); });
  expect([next.mock.calls.length, onDone.mock.calls.length]).toEqual([1, 0]);
  stop();
});
