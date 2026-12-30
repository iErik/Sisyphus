import { useState } from 'react';
import type { StatusWithIssues } from './issues.ts';

/** What someone chose for each status, by its ID. */
type Choices = Partial<Record<string, boolean>>;

const keyOf = (projectId: string) => `sisyphus.collapsed-groups.${projectId}`;

/**
 * Which groups of a project's list are collapsed. This browser remembers it. Done and canceled ones
 * start that way.
 */
export function useCollapsedGroups(projectId: string) {
  const [choices, setChoices] = useState(() => readChoices(projectId));
  const isCollapsed = ({ id, category }: StatusWithIssues) =>
    choices[id] ?? (category === 'DONE' || category === 'CANCELED');
  const setCollapsed = ({ id }: StatusWithIssues, shouldCollapse: boolean) => {
    const change = { [id]: shouldCollapse };
    setChoices({ ...choices, ...change });
    try {
      // Stores only this change, because another tab may have made others.
      localStorage.setItem(keyOf(projectId), JSON.stringify({ ...readChoices(projectId), ...change }));
    } catch {
      // The browser keeps nothing, or has no room left. It still works until the page closes.
    }
  };
  return { isCollapsed, setCollapsed };
}

function readChoices(projectId: string): Choices {
  try {
    const stored = JSON.parse(localStorage.getItem(keyOf(projectId)) ?? '{}') as object;
    return Object.fromEntries(Object.entries(stored).filter(([, choice]) => typeof choice === 'boolean'));
  } catch {
    return {};
  }
}
