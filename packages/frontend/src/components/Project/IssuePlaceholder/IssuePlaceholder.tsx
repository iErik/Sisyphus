/** A gray shape where an issue will appear while it loads. Screen readers skip it. */
export function IssuePlaceholder({ shape, className = '' }: { shape: 'card' | 'row'; className?: string }) {
  if (shape === 'row') {
    return (
      <div aria-hidden="true" className={`flex h-10 items-center gap-3 px-3.5 ${className}`}>
        <div className="size-3.5 rounded-sm bg-placeholder" />
        <div className="h-2 w-16 rounded-full bg-placeholder" />
        <div className="h-3 w-65 rounded-full bg-placeholder" />
        <div className="ml-auto size-5.5 rounded-full bg-placeholder" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className={`glass-card-surface grid h-26 content-start gap-3.5 rounded-[20px] px-3.75 pt-4.5 ${className}`}>
      <div className="h-2 w-10 rounded-full bg-placeholder" />
      <div className="h-3 w-48 rounded-full bg-placeholder" />
      <div className="h-2 w-18 rounded-full bg-placeholder" />
    </div>
  );
}
