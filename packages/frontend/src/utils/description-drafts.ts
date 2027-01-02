import { createContext, use, useSyncExternalStore } from 'react';

export interface DescriptionDraft {
  text: string;
  /** The description version the draft started from. */
  descriptionVersion: number;
}

/** Unsaved description text of one session, in memory only, by issue ID. */
export class DescriptionDrafts {
  readonly #drafts = new Map<string, DescriptionDraft>();
  readonly #listeners = new Set<() => void>();

  get = (id: string): DescriptionDraft | undefined => this.#drafts.get(id);

  set = (id: string, draft: DescriptionDraft): void => {
    const before = this.#drafts.get(id);
    if (before?.text === draft.text && before.descriptionVersion === draft.descriptionVersion) return;
    this.#drafts.set(id, draft);
    this.#notify();
  };

  delete = (id: string): void => {
    if (!this.#drafts.delete(id)) return;
    this.#notify();
  };

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }
}

export const createDescriptionDrafts = () => new DescriptionDrafts();

export const DescriptionDraftsContext = createContext<DescriptionDrafts | undefined>(undefined);

export function useDescriptionDrafts(): DescriptionDrafts {
  const drafts = use(DescriptionDraftsContext);
  if (!drafts) throw new Error('useDescriptionDrafts needs a DescriptionDraftsContext around it');
  return drafts;
}

export function useDescriptionDraft(id: string): DescriptionDraft | undefined {
  const drafts = useDescriptionDrafts();
  return useSyncExternalStore(drafts.subscribe, () => drafts.get(id));
}
