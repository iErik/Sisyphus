const SHAPES = {
  lock: 'M4 7.5h8V13H4ZM5.5 7.5V5.2a2.5 2.5 0 0 1 5 0v2.3',
  warning: 'M8 2.8 14 13H2ZM8 6.6v3M8 11.3v.05',
};

interface IconProps {
  name: keyof typeof SHAPES;
  className?: string;
}

/** Only decorates the text next to it, so screen readers skip it. */
export function Icon({ name, className = '' }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className={`size-4 shrink-0 ${className}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={SHAPES[name]} />
    </svg>
  );
}
