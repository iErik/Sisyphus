import { act } from '@testing-library/react';
import { vi } from 'vitest';

interface Watcher {
  callback: IntersectionObserverCallback;
  targets: Set<Element>;
}

/** Replaces `IntersectionObserver` in jsdom. Tests say which end came into view, as scrolling would. */
export function mockIntersectionObserver() {
  const watchers = new Set<Watcher>();
  class FakeIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '';
    readonly scrollMargin = '';
    readonly thresholds: readonly number[] = [];
    private readonly watcher: Watcher;
    constructor(callback: IntersectionObserverCallback) {
      this.watcher = { callback, targets: new Set() };
      watchers.add(this.watcher);
    }
    observe(target: Element) { this.watcher.targets.add(target); }
    unobserve(target: Element) { this.watcher.targets.delete(target); }
    disconnect() { this.watcher.targets.clear(); watchers.delete(this.watcher); }
    takeRecords(): IntersectionObserverEntry[] { return []; }
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return {
    show(target: Element | null | undefined) {
      if (!target) throw new Error('There is no end to scroll to');
      const watcher = [...watchers].find((one) => one.targets.has(target));
      if (!watcher) throw new Error('Nothing watches this end');
      act(() => {
        watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver);
      });
    },
  };
}

/** The end of a status's loaded issues that starts loading more when it comes into view. */
export const endOfStatus = (statusId: string): Element | null => document.querySelector(`[data-more="${statusId}"]`);
