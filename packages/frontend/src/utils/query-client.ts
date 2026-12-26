import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { RequestError, type Api } from './api.ts';
import { sessionQuery } from './session.ts';

/**
 * A cache for one session. When the server refuses a request because nobody is signed in, this asks
 * who is signed in now. If that has changed, it reports once that the session ended, however many
 * requests fail and however late their answers arrive.
 */
export function createQueryClient(api: Api, onSessionEnd: () => void): QueryClient {
  let hasEnded = false;
  const checkSession = async () => {
    const before = queryClient.getQueryData(sessionQuery(api).queryKey);
    const now = await queryClient.query({ ...sessionQuery(api), staleTime: 0 });
    if (hasEnded || now.account?.id === before?.account?.id) return;
    hasEnded = true;
    onSessionEnd();
  };
  const onError = (error: Error) => {
    if (!(error instanceof RequestError) || error.code !== 'NOT_SIGNED_IN') return;
    // If this fails too, the page still shows the error of its own request.
    checkSession().catch(() => undefined);
  };
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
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
  return queryClient;
}
