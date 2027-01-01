import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { DescriptionEditor } from './DescriptionEditor.tsx';

vi.mock('./MilkdownDescription.tsx', () => ({
  canEditInMilkdown: () => Promise.reject(new Error('unavailable')),
  MilkdownDescription: () => null,
}));

afterEach(cleanup);

test('says that the editor could not load, offers to try again, and can cancel', async () => {
  const onCancel = vi.fn();
  render(
    <DescriptionEditor initialText="Text" onSave={vi.fn()} onClose={vi.fn()} onCancel={onCancel} />,
  );
  expect(screen.getByRole('status').textContent).toBe('Loading the editor…');
  expect((await screen.findByRole('alert')).textContent).toContain('couldn’t be loaded');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByRole('status').textContent).toBe('Loading the editor…');
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
});
