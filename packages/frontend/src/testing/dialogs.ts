import { act } from '@testing-library/react';

// jsdom doesn't have these. They only open and close the element, without moving the focus.
HTMLDialogElement.prototype.showModal = function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close = function close() {
  this.open = false;
};

/** What a browser does at Escape. If `isForced`, the page can't keep the window open. */
export function pressEscape(dialog: HTMLDialogElement, { isForced = false } = {}): void {
  act(() => {
    const isAllowed = dialog.dispatchEvent(new Event('cancel', { cancelable: !isForced }));
    if (!isAllowed) return;
    dialog.close();
    dialog.dispatchEvent(new Event('close'));
  });
}
