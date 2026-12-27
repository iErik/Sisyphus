import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { pressEscape } from '../../testing/dialogs.ts';
import { SmallWindow } from './SmallWindow.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open(staysOpen: boolean) {
  const onClose = vi.fn();
  render(
    <SmallWindow title="Sure?" description="It can’t be undone." staysOpen={staysOpen} onClose={onClose}>
      <button type="button">Yes</button>
    </SmallWindow>,
  );
  return { onClose, dialog: screen.getByRole<HTMLDialogElement>('dialog', { name: 'Sure?' }) };
}

test.each([false, true])('closes at Escape (forced: %s)', (isForced) => {
  const { onClose, dialog } = open(false);
  pressEscape(dialog, { isForced });
  expect(onClose).toHaveBeenCalledOnce();
});

// Without `closedby`, a page can refuse the first Escape, but not the second.
test.each([
  { isForced: false, timesOpened: 1 },
  { isForced: true, timesOpened: 2 },
])('stays open at Escape while busy (forced: $isForced)', ({ isForced, timesOpened }) => {
  const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
  const { onClose, dialog } = open(true);
  expect(dialog.getAttribute('closedby')).toBe('none');
  pressEscape(dialog, { isForced });
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog.open).toBe(true);
  expect(showModal).toHaveBeenCalledTimes(timesOpened);
});

test("doesn't take a late event for closing, when React's development mode opened it again", () => {
  const { onClose, dialog } = open(false);
  fireEvent(dialog, new Event('close'));
  expect(onClose).not.toHaveBeenCalled();
});
