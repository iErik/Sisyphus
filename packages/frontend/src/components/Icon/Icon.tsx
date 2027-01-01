const SHAPES = {
  archive: 'M2.5 3.25h11v3h-11ZM3.5 6.25v6.5h9v-6.5M6.5 8.75h3',
  back: 'M9.65 4.75 6.4 8l3.25 3.25',
  board: 'M3.5 3.25v9.5M8 3.25v6M12.5 3.25v3.5',
  check: 'M3.5 8.25l3 3 6-6.75',
  collapse: 'M13 3 9 7.25M9 3.25h4v4M3 13l4-4.25M7 12.75H3v-4',
  expand: 'M9.5 2.5h4v4M13.5 2.5 8.75 7.25M6.5 13.5h-4v-4M2.5 13.5 7.25 8.75',
  next: 'M6.35 4.75 9.6 8l-3.25 3.25',
  grip: 'M5.5 4.25a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7M10.5 4.25a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7M5.5 8a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7M10.5 8a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7M5.5 11.75a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7M10.5 11.75a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7',
  chevron: 'M4.75 6.4 8 9.65l3.25-3.25',
  close: 'M4.25 4.25l7.5 7.5M11.75 4.25l-7.5 7.5',
  home: 'M2.75 7 8 2.5 13.25 7v6.25h-3.5v-3.5h-3.5v3.5h-3.5Z',
  info: 'M8 2.25a5.75 5.75 0 1 1 0 11.5a5.75 5.75 0 1 1 0-11.5ZM8 7.5v3.25M8 5.25v.05',
  link: 'M6.8 9.2a2.8 2.8 0 0 0 4 0l2.2-2.2a2.8 2.8 0 0 0-4-4L7.7 4.3M9.2 6.8a2.8 2.8 0 0 0-4 0L3 9a2.8 2.8 0 0 0 4 4l1.3-1.3',
  list: 'M3 4.25h10M3 8h10M3 11.75h10',
  lock: 'M4 7.5h8V13H4ZM5.5 7.5V5.2a2.5 2.5 0 0 1 5 0v2.3',
  members:
    'M8.6 5.2a2.6 2.6 0 1 1-5.2 0a2.6 2.6 0 1 1 5.2 0M1 13.95c.5-2.6 2.4-4 5-4s4.5 1.4 5 4M10.6 2.8a2.6 2.6 0 0 1 0 4.8M12.25 10.3c1.5.6 2.45 1.85 2.75 3.65',
  more: 'M3.5 7.65a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7ZM8 7.65a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7ZM12.5 7.65a.35.35 0 1 1 0 .7a.35.35 0 1 1 0-.7Z',
  plus: 'M8 3.25v9.5M3.25 8h9.5',
  search: 'M11.5 7a4.5 4.5 0 1 1-9 0a4.5 4.5 0 1 1 9 0M10.25 10.25 13.5 13.5',
  settings: 'M2.5 5h5M11.5 5h2M9.5 3v4M2.5 11h2M8.5 11h5M6.5 9v4',
  'sign-out':
    'M6 2H4a1.75 1.75 0 0 0-1.75 1.75v8.5A1.75 1.75 0 0 0 4 14h2M10.25 4.75 13.5 8l-3.25 3.25M13.25 8H6',
  warning: 'M8 2.8 14 13H2ZM8 6.6v3M8 11.3v.05',
};

interface IconProps {
  name: keyof typeof SHAPES;
}

/** Only decorates the text next to it, so screen readers skip it. */
export function Icon({ name }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0"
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
