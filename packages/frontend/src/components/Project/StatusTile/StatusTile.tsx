import { useRef } from 'react';
import type { StatusColor } from '../../../graphql/graphql.ts';
import { Tooltip } from '../../Tooltip/Tooltip.tsx';

const HIGHEST_SHOWN = 999;
const exactNumber = new Intl.NumberFormat('en');

const COLORS: Record<StatusColor, string> = {
  GRAY: 'bg-tile-status-gray',
  BLUE: 'bg-tile-status-blue',
  GREEN: 'bg-tile-status-green',
  YELLOW: 'bg-tile-status-yellow',
  ORANGE: 'bg-tile-status-orange',
  PINK: 'bg-tile-status-pink',
  PURPLE: 'bg-tile-status-purple',
  RED: 'bg-tile-status-red',
};

interface StatusTileProps {
  status: { name: string; color: StatusColor; issueCount: number };
  /** Makes it a button. */
  onOpen?: () => void;
  /** Shows that there's nothing to open, next to tiles that are buttons. */
  isDimmed?: boolean;
}

/** The name of a status and how many issues have it, in its glowing color. A tooltip shows what doesn't fit. */
export function StatusTile({ status: { name, color, issueCount }, onOpen, isDimmed = false }: StatusTileProps) {
  const nameRef = useRef<HTMLSpanElement>(null);
  const exact = exactNumber.format(issueCount);
  const isCutOff = () => {
    if (!nameRef.current) return false;
    // `scrollWidth` is rounded, and would miss a name that's cut off by less than a pixel.
    const text = document.createRange();
    text.selectNodeContents(nameRef.current);
    return text.getBoundingClientRect().width > nameRef.current.getBoundingClientRect().width;
  };
  const look = `relative flex h-14 w-full items-center gap-2.5 rounded-[20px] border border-status-line pr-4 pl-4.25 inset-shadow-[0_0_16px_var(--color-status-glow)] ${COLORS[color]}`;
  // Over its color, but under its text.
  const layer = 'before:absolute before:-inset-px before:rounded-[20px] *:relative';
  const content = (
    <>
      <span ref={nameRef} className="min-w-0 flex-1 truncate text-left font-semibold">{name}</span>{' '}
      <span className="font-count text-[32px]/8 font-black">
        {issueCount > HIGHEST_SHOWN ? (
          <>
            <span aria-hidden="true">{HIGHEST_SHOWN}+</span>
            <span className="sr-only">{exact}</span>
          </>
        ) : (
          issueCount
        )}
      </span>
    </>
  );
  return (
    <Tooltip
      text={`${name}: ${exact} ${issueCount === 1 ? 'issue' : 'issues'}`}
      isNeeded={() => issueCount > HIGHEST_SHOWN || isCutOff()}
    >
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className={`outline-offset-2 outline-primary hover:before:bg-tile-hovered focus-visible:outline-2 ${layer} ${look}`}
        >
          {content}
        </button>
      ) : (
        <div className={isDimmed ? `before:bg-tile-empty ${layer} ${look}` : look}>{content}</div>
      )}
    </Tooltip>
  );
}
