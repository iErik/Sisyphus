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
