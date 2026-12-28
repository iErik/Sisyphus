import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import '../../../testing/dialogs.ts';
import { RequestError } from '../../../utils/api.ts';
import { RevokeWindow } from './RevokeWindow.tsx';

afterEach(cleanup);

/** Opens the window, and revokes a link that the server refuses to revoke for this reason. */
async function revoke(code: string) {
  const onRevoke = vi.fn(() => Promise.reject(new RequestError('refused', 'Too late.', { code })));
  const onDead = vi.fn();
  const onClose = vi.fn();
  const texts = { title: 'Revoke it?', description: 'It stops working.', buttonLabel: 'Revoke link' };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RevokeWindow {...texts} onRevoke={onRevoke} onDead={onDead} onClose={onClose} />
    </QueryClientProvider>,
  );
  expect(screen.getByRole('dialog', { name: 'Revoke it?' }).textContent).toContain('It stops working.');
  fireEvent.click(screen.getByRole('button', { name: 'Revoke link' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Too late.');
  expect(onRevoke).toHaveBeenCalledOnce();
  expect(onClose).not.toHaveBeenCalled();
  return onDead;
}

// A revoked link too: an account can have a newer one, so whoever opened the window decides.
test.each(['INVITE_USED', 'RESET_LINK_EXPIRED', 'RESET_LINK_REVOKED'])('reports a link that was dead already, and says why: %s', async (code) => {
  expect(await revoke(code)).toHaveBeenCalledOnce();
});

test('keeps a link that may still work', async () => {
  expect(await revoke('NOT_ALLOWED')).not.toHaveBeenCalled();
});
