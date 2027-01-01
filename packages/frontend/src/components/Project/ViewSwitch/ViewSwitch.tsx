import type { ProjectView } from '../../../utils/project-view.ts';
import { Icon } from '../../Icon/Icon.tsx';

const VIEWS = [
  { view: 'list', label: 'List' },
  { view: 'board', label: 'Board' },
] as const;

interface ViewSwitchProps {
  view: ProjectView;
  onChoose: (view: ProjectView) => void;
}

/** Switches between the list and the board of a project. */
export function ViewSwitch({ view: current, onChoose }: ViewSwitchProps) {
  return (
    <div role="group" aria-label="View" className="glass-switch flex w-fit rounded-full p-0.75">
      {VIEWS.map(({ view, label }) => (
        <button
          key={view}
          type="button"
          aria-pressed={view === current}
          onClick={() => {
            onChoose(view);
          }}
          className={`flex h-7.5 items-center gap-1.75 rounded-[15px] px-3.25 text-xs outline-offset-2 outline-primary focus-visible:outline-2 ${view === current ? 'glass-view-selected font-semibold text-primary' : 'text-muted hover:bg-hover'}`}
        >
          <Icon name={view} />
          {label}
        </button>
      ))}
    </div>
  );
}
