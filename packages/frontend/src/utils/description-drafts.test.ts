import { expect, test, vi } from 'vitest';
import { createDescriptionDrafts } from './description-drafts.ts';

test('keeps, replaces and deletes drafts by issue, and tells listeners only when something changed', () => {
  const drafts = createDescriptionDrafts();
  const listener = vi.fn();
  const stop = drafts.subscribe(listener);
  expect(drafts.get('BLDR-1')).toBeUndefined();

  drafts.set('BLDR-1', { text: 'First', descriptionVersion: 1 });
  drafts.set('BLDR-1', { text: 'First', descriptionVersion: 1 });
  expect(drafts.get('BLDR-1')).toEqual({ text: 'First', descriptionVersion: 1 });
  expect(listener).toHaveBeenCalledOnce();

  drafts.set('BLDR-1', { text: 'Second', descriptionVersion: 1 });
  drafts.set('BLDR-2', { text: 'Other', descriptionVersion: 4 });
  expect(drafts.get('BLDR-1')).toEqual({ text: 'Second', descriptionVersion: 1 });
  expect(drafts.get('BLDR-2')).toEqual({ text: 'Other', descriptionVersion: 4 });
  expect(listener).toHaveBeenCalledTimes(3);

  drafts.delete('BLDR-1');
  drafts.delete('BLDR-1');
  expect(drafts.get('BLDR-1')).toBeUndefined();
  expect(drafts.get('BLDR-2')).toBeDefined();
  expect(listener).toHaveBeenCalledTimes(4);

  stop();
  drafts.set('BLDR-2', { text: 'Changed', descriptionVersion: 4 });
  expect(listener).toHaveBeenCalledTimes(4);
  expect(createDescriptionDrafts().get('BLDR-2')).toBeUndefined();
});

test('keeps and clears editing baselines by issue, and tells listeners only when something changed', () => {
  const drafts = createDescriptionDrafts();
  const listener = vi.fn();
  drafts.subscribe(listener);
  expect(drafts.getBaseline('BLDR-1')).toBeUndefined();

  drafts.setBaseline('BLDR-1', { text: 'Original', version: 1 });
  drafts.setBaseline('BLDR-1', { text: 'Original', version: 1 });
  expect(drafts.getBaseline('BLDR-1')).toEqual({ text: 'Original', version: 1 });
  expect(listener).toHaveBeenCalledOnce();

  drafts.setBaseline('BLDR-1', { text: 'Rebased', version: 2 });
  expect(drafts.getBaseline('BLDR-1')).toEqual({ text: 'Rebased', version: 2 });
  expect(listener).toHaveBeenCalledTimes(2);

  drafts.deleteBaseline('BLDR-1');
  drafts.deleteBaseline('BLDR-1');
  expect(drafts.getBaseline('BLDR-1')).toBeUndefined();
  expect(listener).toHaveBeenCalledTimes(3);
});
