import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openApp, mockFetch } from '../../testing/open-app.tsx';

mockFetch();

test('shows a "not found" page for an unknown address', async () => {
  openApp('/nowhere');
  expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeDefined();
  const link = screen.getByRole('link', { name: 'Go to the start page' });
  expect(link.getAttribute('href')).toBe('/');
});
