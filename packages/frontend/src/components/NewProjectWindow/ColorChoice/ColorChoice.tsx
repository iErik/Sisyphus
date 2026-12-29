import { useId } from 'react';
import { PROJECT_COLORS, type Project } from '../../../utils/projects.ts';
import { ProjectIcon } from '../../ProjectIcon/ProjectIcon.tsx';

interface ColorChoiceProps {
  color: Project['color'];
  onChange: (color: Project['color']) => void;
}

/** Chooses the color of a project's icon. */
export function ColorChoice({ color, onChange }: ColorChoiceProps) {
  const id = useId();
  return (
    <fieldset>
      <legend className="text-xs font-semibold">Icon</legend>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {PROJECT_COLORS.map((option) => (
          <label
            key={option}
            className="relative grid size-11 cursor-pointer place-items-center rounded-[15px] border-[1.5px] border-transparent outline-offset-2 outline-primary has-checked:border-primary has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name={`${id}-color`}
              aria-label={option.charAt(0) + option.slice(1).toLowerCase()}
              className="sr-only"
              checked={option === color}
              onChange={() => {
                onChange(option);
              }}
            />
            <ProjectIcon color={option} size={34} />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
