import { fireEvent, screen } from '@testing-library/react';

/** Opens the avatar menu, and returns its item that signs out. */
export async function openAvatarMenu(): Promise<HTMLElement> {
  fireEvent.keyDown(await screen.findByRole('button', { name: /account menu/ }), { key: 'Enter' });
  return screen.findByRole('menuitem', { name: 'Sign out' });
}
