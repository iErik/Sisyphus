import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Watcher = { callback: IntersectionObserverCallback; targets: Set<Element> };

export function mockIntersectionObserver() {
  const watchers = new Set<Watcher>();
  const visible = new Set<Element>();
  class FakeIntersectionObserver {
    private readonly watcher: Watcher;
    constructor(callback: IntersectionObserverCallback) {
      this.watcher = { callback, targets: new Set() };
      watchers.add(this.watcher);
    }
    observe(target: Element) {
      this.watcher.targets.add(target);
      if (visible.has(target)) act(() => { this.watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    }
    disconnect() { this.watcher.targets.clear(); watchers.delete(this.watcher); }
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return {
    show(container: Element, markOnly = false) {
      const watcher = [...watchers].find((one) => [...one.targets].some((target) => container.contains(target)));
      const target = watcher && [...watcher.targets].find((one) => container.contains(one));
      if (!watcher || !target) throw new Error('Nothing watches this area');
      if (markOnly) visible.add(target);
      else act(() => { watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    },
  };
}
