import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { TextField } from './TextField.tsx';

afterEach(cleanup);

test('shows and hides a password without losing it', () => {
  render(<TextField label="Password" type="password" name="password" />);
  const input = screen.getByLabelText<HTMLInputElement>('Password');
  fireEvent.change(input, { target: { value: 'push the boulder up' } });
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
  expect(input).toMatchObject({ type: 'text', value: 'push the boulder up' });
  fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
  expect(input.type).toBe('password');
});

test('announces an error, which takes the place of the help', () => {
  const { rerender } = render(<TextField label="Name" help="Anything" />);
  const announcer = screen.getByText('Anything').parentElement;
  expect(announcer?.getAttribute('aria-live')).toBe('polite');
  rerender(<TextField label="Name" help="Anything" error="Enter your name" />);
  // The same element, or a screen reader would miss the change.
  expect(screen.getByText('Enter your name').parentElement).toBe(announcer);
  expect(screen.queryByText('Anything')).toBeNull();
});
