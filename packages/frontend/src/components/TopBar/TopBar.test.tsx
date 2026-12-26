import { screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { openApp, mockFetch } from '../../testing/open-app.tsx';

mockFetch();

test('links the name to the start page', async () => {
  openApp('/nowhere');
  const link = await screen.findByRole('link', { name: 'Sisyphus' });
  expect(link.getAttribute('href')).toBe('/');
});
