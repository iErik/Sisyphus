import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Avatar } from './Avatar.tsx';

afterEach(cleanup);

/** The color that the avatar of someone with this email gets. */
function colorOf(email: string): string {
  render(<Avatar account={{ name: 'Ada', email }} size={30} />);
  const color = /bg-avatar-\w+/.exec(screen.getByText('A').className)?.[0] ?? '';
  cleanup();
  return color;
}

test('gives people different colors, by their email', () => {
  const colors = ['a', 'b', 'c', 'd'].map((name) => colorOf(`${name}@example.com`));
  expect(new Set(colors).size).toBe(4);
});

test('keeps the color when only the capitals of an email differ', () => {
  expect(colorOf('Ada@Example.com')).toBe(colorOf('ada@example.com'));
  // With four colors, plain letters would pass by chance: their capitals are 32 lower.
  expect(colorOf('Ādam@example.com')).toBe(colorOf('ādam@example.com'));
});

test('is hidden from screen readers, because the name is always next to it', () => {
  render(<Avatar account={{ name: 'Ada', email: 'ada@example.com' }} size={30} />);
  expect(screen.getByText('A').closest('[aria-hidden="true"]')).not.toBeNull();
});

test.each([
  ['ada', 'A'],
  ['Ada Lovelace', 'AL'],
  ['Ada King of Lovelace', 'AL'],
  ['🪨 Émile', '🪨É'],
  // Letters and flags that are made of several parts.
  ['e\u0301mile 🇯🇵', 'E\u0301🇯🇵'],
  ['👩‍🚀 Ada', '👩‍🚀A'],
])('shortens %s to %s', (name, initials) => {
  const { container } = render(<Avatar account={{ name, email: 'ada@example.com' }} size={36} />);
  expect(container.textContent).toBe(initials);
});
