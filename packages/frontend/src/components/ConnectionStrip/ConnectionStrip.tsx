import { useEffect, useEffectEvent, useState } from 'react';
import { Button } from '../Button/Button.tsx';
import { Strip } from '../Strip/Strip.tsx';

const SECONDS_BETWEEN_TRIES = 10;

interface ConnectionStripProps {
  isTrying: boolean;
  onTry: () => void;
}

/** Says that the server can't be reached, and tries again by itself until it's gone. */
export function ConnectionStrip({ isTrying, onTry }: ConnectionStripProps) {
  return (
    <Strip
      title="Can’t reach the server"
      message="Check that it’s running."
      detail={isTrying ? 'Trying again…' : <Countdown onEnd={onTry} />}
    >
      <Button
        look="secondary"
        isBusy={isTrying}
        onClick={() => {
          if (!isTrying) onTry();
        }}
      >
        Try again
      </Button>
    </Strip>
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
