import type { Project } from '../../utils/projects.ts';

const COLORS: Record<Project['color'], string> = {
  ORANGE: 'bg-project-orange',
  BLUE: 'bg-project-blue',
  GREEN: 'bg-project-green',
  PURPLE: 'bg-project-purple',
  PINK: 'bg-project-pink',
  GRAY: 'bg-project-gray',
};

interface ProjectIconProps {
  color: Project['color'];
}

/** Only decorates the project's name next to it, so screen readers skip it. */
export function ProjectIcon({ color }: ProjectIconProps) {
  return (
    <span
      aria-hidden="true"
      className={`size-6.5 shrink-0 rounded-[9px] inset-ring inset-ring-project-line ${COLORS[color]}`}
    />
  );
}
