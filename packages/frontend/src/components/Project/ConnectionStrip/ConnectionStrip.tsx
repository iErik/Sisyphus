import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '../../Button/Button.tsx';
import { Icon } from '../../Icon/Icon.tsx';

const SECONDS_BETWEEN_TRIES = 10;

interface ConnectionStripProps {
  isTrying: boolean;
  onTry: () => void;
}

/**
 * Says that the server can't be reached, and tries again by itself until it's gone. It stays in view
 * while the page scrolls.
 */
export function ConnectionStrip({ isTrying, onTry }: ConnectionStripProps) {
  return (
    <div className="sticky top-3.5 z-1 flex h-11 shrink-0 items-center gap-2.5 rounded-full border border-strip-line bg-strip pr-1 pl-4">
      <span className="text-danger">
        <Icon name="warning" />
      </span>
      <p role="alert" className="shrink-0 text-muted">
        <strong className="mr-1.5 font-semibold text-primary">Can’t reach the server</strong> Check that it’s running.
      </p>
      {/* Apart from the message, so that screen readers don't announce every second. */}
      <span className="min-w-0 flex-1 truncate text-muted">
        {isTrying ? 'Trying again…' : <Countdown onEnd={onTry} />}
      </span>
      <Button
        look="secondary"
        isBusy={isTrying}
        onClick={() => {
          if (!isTrying) onTry();
        }}
      >
        Try again
      </Button>
    </div>
  );
}

function Countdown({ onEnd }: { onEnd: () => void }) {
  const [seconds, setSeconds] = useState(SECONDS_BETWEEN_TRIES);
  const end = useEffectEvent(onEnd);
  useEffect(() => {
    const timer = setTimeout(() => {
      // Starts over, in case a try fails so fast that this never leaves the page.
      setSeconds(seconds > 1 ? seconds - 1 : SECONDS_BETWEEN_TRIES);
      if (seconds === 1) end();
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [seconds]);
  return `Next try in ${seconds.toString()} ${seconds === 1 ? 'second' : 'seconds'}.`;
}
