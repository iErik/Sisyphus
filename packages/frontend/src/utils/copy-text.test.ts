import { afterEach, expect, test, vi } from 'vitest';
import { copyValue } from './copy-text.ts';

const setClipboard = (clipboard: object | undefined) => {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
};
afterEach(() => {
  setClipboard(undefined);
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, 'execCommand');
  document.body.innerHTML = '';
});

test('writes with the browser’s clipboard when it can', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  setClipboard({ writeText });
  const execCommand = vi.fn(() => true);
  Object.assign(document, { execCommand });
  await expect(copyValue('Push the boulder')).resolves.toBe(true);
  expect([writeText.mock.calls, execCommand.mock.calls]).toEqual([[['Push the boulder']], []]);
});

test.each([
  ['there is no clipboard', undefined],
  ['the clipboard refuses', { writeText: vi.fn().mockRejectedValue(new Error('Blocked')) }],
])('falls back to the old command when %s', async (_, clipboard) => {
  setClipboard(clipboard);
  const button = Object.assign(document.createElement('button'), { id: 'before' });
  document.body.append(button);
  button.focus();
  Object.assign(document, { execCommand: vi.fn(() => document.querySelector('textarea')?.value === 'Push the boulder') });
  await expect(copyValue('Push the boulder')).resolves.toBe(true);
  expect([document.querySelector('textarea'), document.activeElement]).toEqual([null, button]);
});

test.each([
  ['returns false', vi.fn(() => false)],
  ['throws', vi.fn(() => { throw new Error('Gone'); })],
  ['is missing', undefined],
])('says whether copying worked when the old command %s', async (_, execCommand) => {
  setClipboard(undefined);
  Object.assign(document, { execCommand });
  await expect(copyValue('Push the boulder')).resolves.toBe(false);
  expect(document.querySelector('textarea')).toBeNull();
});
