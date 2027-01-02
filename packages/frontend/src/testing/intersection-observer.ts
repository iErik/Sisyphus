import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Watcher = { callback: IntersectionObserverCallback; targets: Set<Element> };

/** Replaces `IntersectionObserver` in jsdom. Tests say which area's end came into view, as scrolling would. */
export function mockIntersectionObserver() {
  const watchers = new Set<Watcher>();
  let created = 0;
  class FakeIntersectionObserver {
    private readonly watcher: Watcher;
    constructor(callback: IntersectionObserverCallback) {
      created += 1;
      this.watcher = { callback, targets: new Set() };
      watchers.add(this.watcher);
    }
    observe(target: Element) { this.watcher.targets.add(target); }
    disconnect() { this.watcher.targets.clear(); watchers.delete(this.watcher); }
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return {
    get created() { return created; },
    show(container: Element) {
      const watcher = [...watchers].find((one) => [...one.targets].some((target) => container.contains(target)));
      const target = watcher && [...watcher.targets].find((one) => container.contains(one));
      if (!watcher || !target) throw new Error('Nothing watches this area');
      act(() => { watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    },
  };
}
