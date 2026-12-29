import type { Project } from '../../utils/projects.ts';

const COLORS: Record<Project['color'], string> = {
  ORANGE: 'bg-project-orange',
  BLUE: 'bg-project-blue',
  GREEN: 'bg-project-green',
  PURPLE: 'bg-project-purple',
  PINK: 'bg-project-pink',
  GRAY: 'bg-project-gray',
};

const SIZES = { 18: 'size-4.5 rounded-md', 26: 'size-6.5 rounded-[9px]', 34: 'size-8.5 rounded-[11px]' };

interface ProjectIconProps {
  color: Project['color'];
  /** In pixels. */
  size: keyof typeof SIZES;
}

/** Only decorates the project's name next to it, so screen readers skip it. */
export function ProjectIcon({ color, size }: ProjectIconProps) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 inset-ring inset-ring-project-line ${SIZES[size]} ${COLORS[color]}`}
    />
  );
}
