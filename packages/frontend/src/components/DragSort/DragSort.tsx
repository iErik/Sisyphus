import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragCancelEvent,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
  type DraggableAttributes,
  type DraggableSyntheticListeners,
  type KeyboardCoordinateGetter,
  type UniqueIdentifier,
  type UseDroppableArguments,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  type UseSortableArguments,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../Icon/Icon.tsx';

/** The pieces of an item that the keyboard and the mouse use to move it. */
export interface DragSortEntry {
  id: string;
  /** What screen readers call it. Never an internal ID. */
  label: string;
}

/** The keys shared by every sortable list: Space lifts, Space or Enter drops, Escape cancels. */
const KEYBOARD_CODES = {
  start: ['Space'],
  cancel: ['Escape'],
  end: ['Space', 'Enter'],
};

/** Moves to the next or previous item in a vertical list, ignoring left and right. */
export const verticalKeyboardCoordinates: KeyboardCoordinateGetter = (event, { active, context }) => {
  if (event.code === 'Tab') {
    event.preventDefault();
    return;
  }
  if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) return;
  event.preventDefault();
  const step = event.code === 'ArrowDown' ? 1 : event.code === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  const { collisionRect, droppableContainers, droppableRects, over } = context;
  if (!collisionRect) return;
  const containers = droppableContainers
    .getEnabled()
    .flatMap((entry) => {
      const rect = droppableRects.get(entry.id);
      return rect ? [{ id: entry.id, rect }] : [];
    })
    .sort((one, other) => one.rect.top - other.rect.top);
  const current = containers.findIndex((entry) => String(entry.id) === String(over?.id ?? active));
  const from = current >= 0 ? current : containers.findIndex((entry) => String(entry.id) === String(active));
  const target = containers[from + step];
  if (from < 0 || !target) return;
  const activeRect = droppableRects.get(active);
  const isAfterActive = activeRect ? target.rect.top > activeRect.top : step > 0;
  const offset = {
    x: isAfterActive ? collisionRect.width - target.rect.width : 0,
    y: isAfterActive ? collisionRect.height - target.rect.height : 0,
  };
  const aligned = offset.x !== 0 && offset.y !== 0;
  return {
    x: target.rect.left - (aligned ? 0 : offset.x),
    y: target.rect.top - (aligned ? 0 : offset.y),
  };
};

/** Announces lifts, moves, drops and cancellations with labels and positions, never internal IDs. */
export function createDragSortAnnouncements(entries: readonly DragSortEntry[]): Announcements {
  const byId = new Map(entries.map((entry, index) => [entry.id, { label: entry.label, position: index + 1 }]));
  const find = (id: UniqueIdentifier | null | undefined) => (id == null ? undefined : byId.get(String(id)));
  const of = (count: number) => `of ${count.toString()}`;
  return {
    onDragStart: ({ active }) => {
      const item = find(active.id);
      return item && `Lifted ${item.label}, position ${item.position.toString()} ${of(entries.length)}.`;
    },
    onDragOver: ({ active, over }) => {
      if (!over || over.id === active.id) return undefined;
      const item = find(active.id);
      const place = find(over.id);
      return item && place && `${item.label}, position ${place.position.toString()} ${of(entries.length)}.`;
    },
    onDragEnd: ({ active, over }) => {
      const item = find(active.id);
      if (!item) return undefined;
      if (over?.id === active.id) return `No move. ${item.label} stayed at position ${item.position.toString()} ${of(entries.length)}.`;
      const place = find(over?.id);
      return place
        ? `Moved ${item.label} to position ${place.position.toString()} ${of(entries.length)}.`
        : `Move canceled. ${item.label} is back at position ${item.position.toString()} ${of(entries.length)}.`;
    },
    onDragCancel: ({ active }) => {
      const item = find(active.id);
      return item && `Move canceled. ${item.label} is back at position ${item.position.toString()} ${of(entries.length)}.`;
    },
  };
}

interface DragSortProviderProps {
  entries: readonly DragSortEntry[];
  /** What the items are, such as "link", for the instructions screen readers get. */
  kind: string;
  coordinateGetter?: KeyboardCoordinateGetter;
  instructions?: string;
  children: ReactNode;
  onDragStart?: (event: DragStartEvent) => void;
  onDragOver?: (event: DragOverEvent) => void;
  onDragEnd?: (event: DragEndEvent) => void;
  onDragCancel?: (event: DragCancelEvent) => void;
}

/** The shared drag-and-drop context. Only our components import `@dnd-kit/*`. */
export function DragSortProvider({
  entries,
  kind,
  coordinateGetter = verticalKeyboardCoordinates,
  instructions,
  children,
  onDragStart,
  onDragOver,
  onDragEnd,
  onDragCancel,
}: DragSortProviderProps) {
  const pointerOptions = useMemo(() => ({ activationConstraint: { distance: 4 } }), []);
  const keyboardOptions = useMemo(() => ({ coordinateGetter, keyboardCodes: KEYBOARD_CODES }), [coordinateGetter]);
  const sensors = useSensors(useSensor(PointerSensor, pointerOptions), useSensor(KeyboardSensor, keyboardOptions));
  const announcements = useMemo(() => createDragSortAnnouncements(entries), [entries]);
  const screenReaderInstructions = instructions ?? `Press Space to pick up a ${kind}. Use the Up and Down arrow keys to move it, Space or Enter to drop it, and Escape to put it back.`;
  return (
    <DndContext
      sensors={sensors}
      accessibility={{ announcements, screenReaderInstructions: { draggable: screenReaderInstructions } }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={onDragCancel}
    >
      {children}
    </DndContext>
  );
}

/** The handle parts returned by `DragSortItem`. */
export interface DragSortHandleProps {
  setActivator: (node: HTMLElement | null) => void;
  attributes: DraggableAttributes;
  listeners: DraggableSyntheticListeners | undefined;
  isDragging: boolean;
}

export interface DragSortItemRender {
  setNodeRef: (node: HTMLElement | null) => void;
  style: CSSProperties;
  isDragging: boolean;
  handle: DragSortHandleProps;
}

/** Makes one item sortable. Its render function puts the row ref on the item and the handle props on the handle. */
export function DragSortItem({
  id,
  disabled = false,
  data,
  strategy,
  children,
}: {
  id: string;
  disabled?: boolean;
  data?: UseSortableArguments['data'];
  strategy?: UseSortableArguments['strategy'];
  children: (render: DragSortItemRender) => ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
    data,
    strategy,
  });
  return children({
    setNodeRef,
    style: { transform: CSS.Transform.toString(transform), transition },
    isDragging,
    handle: { setActivator: setActivatorNodeRef, attributes, listeners, isDragging },
  });
}

/** A button with our drag handle icon, hidden from the visual design until someone needs it. */
export function DragSortHandle({ setActivator, attributes, listeners, isDragging, label, disabled = false }: DragSortHandleProps & { label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      ref={setActivator}
      {...attributes}
      {...listeners}
      aria-label={`Reorder ${label}`}
      aria-disabled={disabled}
      className={`grid size-8 shrink-0 place-items-center rounded-full outline-primary hover:bg-plain-button-hovered focus-visible:outline-2 aria-disabled:text-disabled aria-disabled:hover:bg-transparent ${isDragging ? 'text-primary' : 'text-muted'}`}
    >
      <Icon name="grip" />
    </button>
  );
}

/** Reorders a single vertical list. The page gets the new order on drop, not while moving. */
export function DragSortList<T extends { id: string }>({
  items,
  labelOf,
  kind,
  onMove,
  onDragStart,
  onDragCancel,
  children,
}: {
  items: readonly T[];
  labelOf: (item: T) => string;
  kind: string;
  onMove: (next: T[], moved: T, below: string | null) => void;
  onDragStart?: (id: string) => void;
  onDragCancel?: () => void;
  children: (items: readonly T[]) => ReactNode;
}) {
  const entries = items.map((item) => ({ id: item.id, label: labelOf(item) }));
  return (
    <DragSortProvider
      entries={entries}
      kind={kind}
      onDragStart={({ active }) => {
        onDragStart?.(String(active.id));
      }}
      onDragCancel={() => {
        onDragCancel?.();
      }}
      onDragEnd={({ active, over }) => {
        if (!over || active.id === over.id) return;
        const from = items.findIndex((item) => item.id === String(active.id));
        const to = items.findIndex((item) => item.id === String(over.id));
        if (from < 0 || to < 0 || from === to) return;
        const next = arrayMove([...items], from, to);
        const moved = next[to];
        if (!moved) return;
        onMove(next, moved, next[to - 1]?.id ?? null);
      }}
    >
      <SortableContext items={items.map((item) => item.id)} strategy={verticalListSortingStrategy}>
        {children(items)}
      </SortableContext>
    </DragSortProvider>
  );
}

/** A droppable region for the board's columns, used by parts built later. */
export function DragSortDroppable({
  id,
  data,
  disabled = false,
  children,
}: {
  id: string;
  data?: UseDroppableArguments['data'];
  disabled?: boolean;
  children: (props: { setNodeRef: (node: HTMLElement | null) => void; isOver: boolean }) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, data, disabled });
  return children({ setNodeRef, isOver });
}

/** A dragged copy for the board, used by parts built later. */
export function DragSortOverlay({ children }: { children: ReactNode }) {
  return <DragOverlay>{children}</DragOverlay>;
}
