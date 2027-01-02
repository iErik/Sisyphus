import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Watcher = { callback: IntersectionObserverCallback; targets: Set<Element> };

/** Replaces `IntersectionObserver` in jsdom. Tests say which area's end came into view, as scrolling would. */
export function mockIntersectionObserver() {
  const watchers = new Set<Watcher>();
  let created = 0;
  class FakeIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '';
    readonly scrollMargin = '';
    readonly thresholds: readonly number[] = [];
    private readonly watcher: Watcher;
    constructor(callback: IntersectionObserverCallback) {
      created += 1;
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
    get created() { return created; },
    /** Reports that something inside this area came into view. */
    show(container: Element) {
      const watcher = [...watchers].find((one) => [...one.targets].some((target) => container.contains(target)));
      const target = watcher && [...watcher.targets].find((one) => container.contains(one));
      if (!watcher || !target) throw new Error('Nothing watches this area');
      act(() => { watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    },
  };
}
