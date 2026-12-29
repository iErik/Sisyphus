/** How many cards each column seems to have. */
const COLUMNS = [3, 2, 2, 1, 3];
const BOX = 'border border-line bg-issue-card';

/** Gray shapes in the form of the board, if it takes a while to load. Screen readers skip them. */
export function BoardPlaceholder() {
  return (
    <div aria-hidden="true" className="-mx-6 flex animate-appear-late gap-3 overflow-hidden px-6">
      {COLUMNS.map((cards, column) => (
        <div key={column} className="w-67.25 shrink-0">
          <div className={`flex h-14 items-center rounded-[20px] pl-4.25 ${BOX}`}>
            <div className="h-2.5 w-20 rounded-full bg-placeholder" />
          </div>
          {Array.from({ length: cards }, (_, card) => (
            <div key={card} className={`mt-2 grid h-26 content-start gap-3.5 rounded-[18px] px-3.75 pt-4.5 ${BOX}`}>
              <div className="h-2 w-10 rounded-full bg-placeholder" />
              <div className="h-3 w-48 rounded-full bg-placeholder" />
              <div className="h-2 w-18 rounded-full bg-placeholder" />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
