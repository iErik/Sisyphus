import type { UseQueryResult } from '@tanstack/react-query';
import { useState } from 'react';
import { RequestError } from './api.ts';

/**
 * Whether the server couldn't be reached when a page last asked for what it shows. That stays true
 * while the page asks again, when the queries themselves can forget why they failed. It also stays true
 * when someone opens another project, because only an answer shows that the server is back.
 */
export function useConnection(queries: UseQueryResult[]) {
  const [wasLost, setWasLost] = useState(false);
  const isTrying = queries.some(({ isFetching }) => isFetching);
  const isLost = queries.some(({ error }) => isUnreachable(error)) || (wasLost && isTrying);
  if (isLost !== wasLost) setWasLost(isLost);
  return {
    isLost,
    isTrying,
    tryAgain: () => {
      for (const query of queries) void query.refetch();
    },
  };
}

const isUnreachable = (error: Error | null) => error instanceof RequestError && error.failure === 'unreachable';
