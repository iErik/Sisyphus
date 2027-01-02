import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createElement, useRef } from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { findAnchor, restoreAnchor, useScrollAnchor } from './scroll-anchor.ts';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const SCROLLER_TOP = 100;
const SCROLLER_HEIGHT = 200;
const ROW_HEIGHT = 40;

function makeScroller() {
  const scroller = document.createElement('div');
  Object.defineProperty(scroller, 'getBoundingClientRect', {
    value: () => new DOMRect(0, SCROLLER_TOP, 300, SCROLLER_HEIGHT),
  });
  const place = (row: HTMLElement, top: number) => {
    Object.defineProperty(row, 'getBoundingClientRect', {
      value: () => new DOMRect(0, SCROLLER_TOP + top - scroller.scrollTop, 300, ROW_HEIGHT),
      configurable: true,
      writable: true,
    });
  };
  const addRow = (id: string, top: number) => {
    const row = document.createElement('div');
    row.id = id;
    row.dataset.row = 'true';
    place(row, top);
    scroller.append(row);
    return { row, place: (next: number) => { place(row, next); } };
  };
  return { scroller, addRow };
}

test('finds the first issue that is at least partly in view, with its offset', () => {
  const { scroller, addRow } = makeScroller();
  scroller.scrollTop = 150;
  // Its bottom is at 90, above the scroller's top at 100.
  const above = addRow('above', 100);
  const first = addRow('first', 160);
  const second = addRow('second', 210);
  addRow('below', 400);
  expect(findAnchor(scroller)).toEqual({ id: 'first', offset: 10 });
  above.place(120);
  expect(findAnchor(scroller)).toEqual({ id: 'above', offset: -30 });
  expect(first.row.id).toBe('first');
  expect(second.row.id).toBe('second');
});

test('moves the scroller when issues are inserted above, keeping the anchor in place', () => {
  const { scroller, addRow } = makeScroller();
  const first = addRow('first', 160);
  scroller.scrollTop = 150;
  const anchor = findAnchor(scroller);
  expect(anchor).toEqual({ id: 'first', offset: 10 });
  if (!anchor) throw new Error('No anchor');

  // A new issue above pushes everything down by 100 pixels.
  addRow('new', 60);
  first.place(260);
  const next = restoreAnchor(scroller, anchor);
  expect(scroller.scrollTop).toBe(250);
  expect(next).toEqual({ id: 'first', offset: 10 });
});

test('leaves the scroller alone when nothing above moves, such as loading more below', () => {
  const { scroller, addRow } = makeScroller();
  addRow('first', 160);
  scroller.scrollTop = 150;
  const anchor = findAnchor(scroller);
  if (!anchor) throw new Error('No anchor');
  expect(restoreAnchor(scroller, anchor)).toBe(anchor);
  expect(scroller.scrollTop).toBe(150);
});

test('starts from the new top when the anchor is gone', () => {
  const { scroller, addRow } = makeScroller();
  const first = addRow('first', 160);
  scroller.scrollTop = 150;
  const anchor = findAnchor(scroller);
  if (!anchor) throw new Error('No anchor');
  first.row.remove();
  addRow('other', 170);
  scroller.scrollTop = 150;
  expect(restoreAnchor(scroller, anchor)).toEqual({ id: 'other', offset: 20 });
  expect(scroller.scrollTop).toBe(150);
});

test('finds the anchor among 5,000 rows with only logarithmic rect reads', () => {
  const { scroller, addRow } = makeScroller();
  const reads = vi.fn();
  for (let index = 0; index < 5000; index += 1) {
    const { row } = addRow(`row-${index.toString()}`, index * ROW_HEIGHT);
    const rect = row.getBoundingClientRect.bind(row);
    row.getBoundingClientRect = () => {
      reads();
      return rect();
    };
  }
  scroller.scrollTop = 100_000;
  expect(findAnchor(scroller)).toEqual({ id: 'row-2500', offset: 0 });
  expect(reads.mock.calls.length).toBeLessThanOrEqual(16);
});

function Harness({ items, show = true }: { items: string[]; show?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const anchorRef = useScrollAnchor(ref, items);
  if (!show) return createElement('p', null, 'Empty');
  return createElement(
    'div',
    { ref: anchorRef, 'data-testid': 'scroller' },
    items.map((id) => createElement('a', { key: id, id, 'data-row': true, href: '#' }, id)),
  );
}

test('keeps tracking scroll when the scroller mounts after the first render', () => {
  const { rerender } = render(createElement(Harness, { show: false, items: [] }));
  const items = Array.from({ length: 10 }, (_, index) => `issue-${(index + 1).toString()}`);
  rerender(createElement(Harness, { show: true, items }));
  const scroller = screen.getByTestId('scroller');
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this === scroller) return new DOMRect(0, SCROLLER_TOP, 300, SCROLLER_HEIGHT);
    if (this instanceof HTMLElement && this.matches('[data-row]') && scroller.contains(this)) {
      const rows = [...scroller.querySelectorAll<HTMLElement>('[data-row]')];
      const index = rows.indexOf(this);
      return new DOMRect(0, SCROLLER_TOP + index * ROW_HEIGHT - scroller.scrollTop, 300, ROW_HEIGHT);
    }
    return new DOMRect();
  });
  scroller.scrollTop = 170;
  fireEvent.scroll(scroller);
  rerender(createElement(Harness, { show: true, items: ['new', ...items] }));
  expect(scroller.scrollTop).toBe(210);
});
