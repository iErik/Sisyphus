const SHAPES = {
  row: ['flex h-10 items-center gap-3 px-3.5', ['size-3.5 rounded-sm bg-placeholder', 'h-2 w-16 rounded-full bg-placeholder', 'h-3 w-65 rounded-full bg-placeholder', 'ml-auto size-5.5 rounded-full bg-placeholder']],
  card: ['glass-card-surface grid h-26 content-start gap-3.5 rounded-[20px] px-3.75 pt-4.5', ['h-2 w-10 rounded-full bg-placeholder', 'h-3 w-48 rounded-full bg-placeholder', 'h-2 w-18 rounded-full bg-placeholder']],
} as const;

/** A gray shape where an issue will appear while it loads. Screen readers skip it. */
export function IssuePlaceholder({ shape, className = '' }: { shape: 'card' | 'row'; className?: string }) {
  const [box, parts] = SHAPES[shape];
  return (
    <div aria-hidden="true" className={`${box} ${className}`}>
      {parts.map((part) => <div key={part} className={part} />)}
    </div>
  );
}
