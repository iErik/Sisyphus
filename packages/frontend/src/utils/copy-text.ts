/** Copies all the text of a field, and says whether that worked. If not, the text is selected. */
export async function copyText(field: HTMLInputElement): Promise<boolean> {
  // Browsers leave this out on plain HTTP pages, whatever its type says.
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard) {
    try {
      await clipboard.writeText(field.value);
      return true;
    } catch {
      // The browser doesn't allow it, so try the old way.
    }
  }
  const focused = document.activeElement;
  field.focus();
  field.select();
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- The only way on plain HTTP pages.
    if (!document.execCommand('copy')) return false;
  } catch {
    // Browsers may remove it one day.
    return false;
  }
  if (focused instanceof HTMLElement) focused.focus();
  return true;
}

/** Copies text, and says whether that worked. Falls back to an old command on plain HTTP pages. */
export async function copyValue(text: string): Promise<boolean> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard) {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // The browser doesn't allow it, so try the old way.
    }
  }
  return copyBySelection(text);
}

function copyBySelection(text: string): boolean {
  const focused = document.activeElement;
  const field = document.createElement('textarea');
  Object.assign(field, { value: text, readOnly: true });
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, { position: 'fixed', left: '-9999px', opacity: '0', pointerEvents: 'none' });
  // An open dialog makes everything outside it inert, so the field goes inside it.
  (document.querySelector('dialog[open]') ?? document.body).append(field);
  field.select();
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- The only way on plain HTTP pages.
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
  }
}
