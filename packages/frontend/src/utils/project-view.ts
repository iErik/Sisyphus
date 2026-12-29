import { useState } from 'react';

export type ProjectView = 'board' | 'list';

const keyOf = (projectId: string) => `sisyphus.project-view.${projectId}`;

/**
 * Whether a project shows its issues as a board or as a list. This browser remembers it for each
 * project. The board comes first, also while the project isn't known yet.
 */
export function useProjectView(projectId = '') {
  const [chosen, setChosen] = useState<{ projectId: string; view: ProjectView }>();
  const choose = (view: ProjectView) => {
    setChosen({ projectId, view });
    try {
      localStorage.setItem(keyOf(projectId), view);
    } catch {
      // The browser keeps nothing, or has no room left. It still works until the page closes.
    }
  };
  return { view: chosen?.projectId === projectId ? chosen.view : readView(projectId), choose };
}

function readView(projectId: string): ProjectView {
  try {
    return localStorage.getItem(keyOf(projectId)) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
}
