import { useState } from 'react';

export type ProjectView = 'board' | 'list';

const keyOf = (prefix: string) => `sisyphus.project-view.${prefix}`;

/**
 * Whether a project shows its issues as a board or as a list. The board comes first, and this browser
 * remembers what someone chose for each project. It goes by the prefix, which is known before the
 * server answers.
 */
export function useProjectView(prefix: string) {
  const [shown, setShown] = useState(() => ({ prefix, view: readView(prefix) }));
  // Only when a project opens, so that another tab never changes the view while someone reads.
  if (shown.prefix !== prefix) setShown({ prefix, view: readView(prefix) });
  const choose = (view: ProjectView) => {
    setShown({ prefix, view });
    try {
      localStorage.setItem(keyOf(prefix), view);
    } catch {
      // The browser keeps nothing, or has no room left. It still works until another project opens.
    }
  };
  return { view: shown.view, choose };
}

function readView(prefix: string): ProjectView {
  try {
    return localStorage.getItem(keyOf(prefix)) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
}
