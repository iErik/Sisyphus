import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Watcher = { callback: IntersectionObserverCallback; targets: Set<Element> };

export function mockIntersectionObserver() {
  const watchers = new Set<Watcher>();
  const visibleAreas = new Set<Element>();
  class FakeIntersectionObserver {
    private readonly watcher: Watcher;
    constructor(callback: IntersectionObserverCallback) {
      this.watcher = { callback, targets: new Set() };
      watchers.add(this.watcher);
    }
    observe(target: Element) {
      this.watcher.targets.add(target);
      if ([...visibleAreas].some((area) => area.contains(target))) act(() => { this.watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    }
    disconnect() { this.watcher.targets.clear(); watchers.delete(this.watcher); }
  }
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  return {
    show(container: Element) {
      const watcher = [...watchers].find((one) => [...one.targets].some((target) => container.contains(target)));
      const target = watcher && [...watcher.targets].find((one) => container.contains(one));
      if (!watcher || !target) throw new Error('Nothing watches this area');
      act(() => { watcher.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], {} as IntersectionObserver); });
    },
    markVisible(container: Element) { visibleAreas.add(container); },
  };
}
