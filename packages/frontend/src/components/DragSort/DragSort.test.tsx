import { expect, test, vi } from 'vitest';
import { createDragSortAnnouncements, verticalKeyboardCoordinates } from './DragSort.tsx';

const entries = [
  { id: 'id-a', label: 'Docs' },
  { id: 'id-b', label: 'Example' },
  { id: 'id-c', label: 'Wiki' },
];

test('announces lifts, moves, drops and cancellations with labels and positions, never IDs', () => {
  const announcements = createDragSortAnnouncements(entries);
  const start = announcements.onDragStart({ active: { id: 'id-a' } } as never);
  expect(start).toBe('Lifted Docs, position 1 of 3.');
  const over = announcements.onDragOver({ active: { id: 'id-a' }, over: { id: 'id-b' } } as never);
  expect(over).toBe('Docs, position 2 of 3.');
  expect(announcements.onDragOver({ active: { id: 'id-a' }, over: { id: 'id-a' } } as never)).toBeUndefined();
  const end = announcements.onDragEnd({ active: { id: 'id-a' }, over: { id: 'id-c' } } as never);
  expect(end).toBe('Moved Docs to position 3 of 3.');
  const stay = announcements.onDragEnd({ active: { id: 'id-a' }, over: { id: 'id-a' } } as never);
  expect(stay).toBe('No move. Docs stayed at position 1 of 3.');
  const cancel = announcements.onDragCancel({ active: { id: 'id-b' }, over: null } as never);
  expect(cancel).toBe('Move canceled. Example is back at position 2 of 3.');
  for (const text of [start, over, end, stay, cancel]) expect(text).not.toContain('id-');
});

const event = (code: string) => {
  const preventDefault = vi.fn();
  return { event: { code, preventDefault } as unknown as KeyboardEvent, preventDefault };
};
const args = (overId: string | undefined) =>
  ({
    active: 'id-a',
    currentCoordinates: { x: 0, y: 0 },
    context: {
      collisionRect: { left: 0, top: 0, width: 100, height: 44, right: 100, bottom: 44 },
      over: overId ? { id: overId } : null,
      droppableContainers: { getEnabled: () => entries.map(({ id }) => ({ id })) },
      droppableRects: new Map(entries.map(({ id }, index) => [id, { left: 0, top: index * 44, width: 100, height: 44, right: 100, bottom: index * 44 + 44 }])),
    },
  }) as unknown as Parameters<typeof verticalKeyboardCoordinates>[1];

test('moves to the previous or next item with Up and Down, including after an earlier move', () => {
  const down = event('ArrowDown');
  expect(verticalKeyboardCoordinates(down.event, args(undefined))).toEqual({ x: 0, y: 44 });
  expect(down.preventDefault).toHaveBeenCalled();
  expect(verticalKeyboardCoordinates(event('ArrowDown').event, args('id-b'))).toEqual({ x: 0, y: 88 });
  expect(verticalKeyboardCoordinates(event('ArrowUp').event, args('id-b'))).toEqual({ x: 0, y: 0 });
  expect(verticalKeyboardCoordinates(event('ArrowUp').event, args(undefined))).toBeUndefined();
  expect(verticalKeyboardCoordinates(event('ArrowDown').event, args('id-c'))).toBeUndefined();
});

test('keeps Left, Right and Tab from moving, dropping or changing the focus', () => {
  for (const code of ['ArrowLeft', 'ArrowRight', 'Tab']) {
    const key = event(code);
    expect(verticalKeyboardCoordinates(key.event, args(undefined))).toBeUndefined();
    expect(key.preventDefault).toHaveBeenCalled();
  }
});
