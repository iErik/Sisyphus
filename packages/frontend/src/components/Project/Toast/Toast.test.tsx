import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Toast } from './Toast.tsx';

afterEach(() => { cleanup(); vi.useRealTimers(); });
test('keeps one live region through messages, and removes the message after four seconds', () => {
  vi.useFakeTimers();
  const onDone = vi.fn();
  const { rerender } = render(<Toast message="Link copied" sequence={1} onDone={onDone} />);
  const status = screen.getByRole('status');
  expect([status.textContent, screen.getByText('Link copied').closest('[role="status"]')]).toEqual(['Link copied', status]);
  act(() => { vi.advanceTimersByTime(3999); });
  expect(onDone).not.toHaveBeenCalled();
  act(() => { vi.advanceTimersByTime(1); });
  expect(onDone).toHaveBeenCalledOnce();
  rerender(<Toast message="" sequence={2} onDone={onDone} />);
  expect([document.querySelector('[aria-live="polite"]'), screen.queryByRole('status'), status.textContent]).toEqual([status, null, '']);
});
test('uses an error look and announces an error right away', () => {
  render(<Toast message="Couldn’t copy the link." tone="error" sequence={1} onDone={() => undefined} />);
  const alert = screen.getByRole('alert');
  expect([alert.textContent, alert.getAttribute('aria-live'), screen.queryByRole('status')]).toEqual(['Couldn’t copy the link.', 'assertive', null]);
});
