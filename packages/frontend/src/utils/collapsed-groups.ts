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
  const toggle = (status: StatusWithIssues) => {
    // Reads them again, because another tab may have changed some.
    const changed = { ...readChoices(projectId), ...choices, [status.id]: !isCollapsed(status) };
    setChoices(changed);
    try {
      localStorage.setItem(keyOf(projectId), JSON.stringify(changed));
    } catch {
      // The browser keeps nothing, or has no room left. It still works until the page closes.
    }
  };
  return { isCollapsed, toggle };
}

function readChoices(projectId: string): Choices {
  try {
    const stored = JSON.parse(localStorage.getItem(keyOf(projectId)) ?? '{}') as object;
    return Object.fromEntries(Object.entries(stored).filter(([, choice]) => typeof choice === 'boolean'));
  } catch {
    return {};
  }
}
