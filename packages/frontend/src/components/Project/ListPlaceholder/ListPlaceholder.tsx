const TILES = Array.from({ length: 6 }, (_, index) => index);
const ROWS = Array.from({ length: 12 }, (_, index) => index);

/** Gray shapes in the form of the list, if it takes a while to load. Screen readers skip them. */
export function ListPlaceholder() {
  return (
    <div aria-hidden="true" className="flex flex-1 animate-appear-late flex-col gap-3">
      <div className="flex gap-2.5 overflow-hidden">
        {TILES.map((tile) => (
          <div key={tile} className="flex h-14 flex-1 items-center rounded-[20px] border border-line bg-card pl-4.5">
            <div className="h-2.5 w-20 rounded-full bg-placeholder" />
          </div>
        ))}
      </div>
      <div className="h-0 min-h-80 grow overflow-hidden rounded-[28px] border border-line bg-card px-2.5 pt-1 pb-3">
        {ROWS.map((row) => (
          <div key={row} className="flex h-10 items-center gap-3 px-3.5">
            <div className="size-3.5 rounded-sm bg-placeholder" />
            <div className="h-2 w-16 rounded-full bg-placeholder" />
            <div className="h-3 w-65 rounded-full bg-placeholder" />
            <div className="ml-auto size-5.5 rounded-full bg-placeholder" />
          </div>
        ))}
      </div>
    </div>
  );
}
