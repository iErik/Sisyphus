import { afterEach, expect, test, vi } from 'vitest';
import { copyText } from './copy-text.ts';

const clipboard = (value: object | undefined) => { Object.defineProperty(navigator, 'clipboard', { configurable: true, value }); };
const command = (execCommand: (() => boolean) | undefined) => { Object.assign(document, { execCommand }); };
afterEach(() => { clipboard(undefined); vi.restoreAllMocks(); Reflect.deleteProperty(document, 'execCommand'); document.body.innerHTML = ''; });

test('writes with the browser’s clipboard when it can', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  clipboard({ writeText });
  const execCommand = vi.fn(() => true);
  command(execCommand);
  await expect(copyText('Push the boulder')).resolves.toBe(true);
  expect([writeText.mock.calls, execCommand.mock.calls]).toEqual([[['Push the boulder']], []]);
});

test.each([['there is no clipboard', undefined], ['the clipboard refuses', { writeText: vi.fn().mockRejectedValue(new Error('Blocked')) }]])('falls back when %s', async (_, value) => {
  clipboard(value);
  const button = Object.assign(document.createElement('button'), { id: 'before' });
  document.body.append(button);
  button.focus();
  command(vi.fn(() => document.querySelector('textarea')?.value === 'Push the boulder'));
  await expect(copyText('Push the boulder')).resolves.toBe(true);
  expect([document.querySelector('textarea'), document.activeElement]).toEqual([null, button]);
});

test.each([['returns false', vi.fn(() => false)], ['throws', vi.fn(() => { throw new Error('Gone'); })], ['is missing', undefined]])('says whether copying worked when the old command %s', async (_, execCommand) => {
  clipboard(undefined);
  command(execCommand);
  await expect(copyText('Push the boulder')).resolves.toBe(false);
  expect(document.querySelector('textarea')).toBeNull();
});
