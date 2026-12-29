import { QueryClient } from '@tanstack/react-query';

/** A cache for one session. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Show errors at once, with a way to try again, rather than after several silent attempts.
        retry: false,
        // The server can be on this computer or network, so ask it even without internet access.
        networkMode: 'always',
      },
      mutations: { networkMode: 'always' },
    },
  });
}
