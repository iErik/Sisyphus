import { useEffect, useReducer } from 'react';

/** Renders a component again every minute, so that what it says about the time stays true. */
export function useEveryMinute(): void {
  const [, renderAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    const timer = setInterval(renderAgain, 60_000);
    return () => { clearInterval(timer); };
  }, []);
}
