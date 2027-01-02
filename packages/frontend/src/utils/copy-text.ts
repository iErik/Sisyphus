/** Copies all the text of a field, and says whether that worked. If not, the text stays selected. */
export async function copyField(field: HTMLInputElement): Promise<boolean> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard && (await writeWithClipboard(clipboard, field.value))) return true;
  const focused = document.activeElement;
  field.focus();
  field.select();
  if (!copyWithCommand()) return false;
  if (focused instanceof HTMLElement) focused.focus();
  return true;
}
/** Copies text, and says whether that worked. Falls back to an old command on plain HTTP pages. */
export async function copyText(text: string): Promise<boolean> {
  const clipboard = navigator.clipboard as Clipboard | undefined;
  if (clipboard && (await writeWithClipboard(clipboard, text))) return true;
  const focused = document.activeElement;
  const field = document.createElement('textarea');
  Object.assign(field, { value: text, readOnly: true });
  field.setAttribute('aria-hidden', 'true');
  Object.assign(field.style, { position: 'fixed', left: '-9999px', opacity: '0', pointerEvents: 'none' });
  // An open dialog makes everything outside it inert, so the field goes inside it.
  (document.querySelector('dialog[open]') ?? document.body).append(field);
  field.select();
  const copied = copyWithCommand();
  field.remove();
  if (focused instanceof HTMLElement && focused.isConnected) focused.focus();
  return copied;
}
function copyWithCommand(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- The only way on plain HTTP pages.
    return document.execCommand('copy');
  } catch {
    // Browsers may remove it one day.
    return false;
  }
}
async function writeWithClipboard(clipboard: Clipboard, text: string): Promise<boolean> {
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    // The browser doesn't allow it, so try the old way.
    return false;
  }
}
