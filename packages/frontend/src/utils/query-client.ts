import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { RequestError, type Api } from './api.ts';
import { isSigningOut, sessionQuery, type Session } from './session.ts';

/**
 * A cache for one session. When the server refuses a request because nobody is signed in, this asks
 * who is signed in now. If that has changed, it reports that the session ended, unless someone is
 * just signing out.
 */
export function createQueryClient(api: Api, onSessionEnd: () => void): QueryClient {
  const checkSession = async () => {
    const before = queryClient.getQueryData(sessionQuery(api).queryKey);
    // Keeps this answer apart. If signing out then fails, the page still belongs to the same person,
    // and the next refused request has to notice that they aren't signed in.
    const now = await queryClient.query({
      queryKey: ['session-check'],
      queryFn: () => api.get<Session>('/auth/session'),
    });
    if (now.account?.id === before?.account?.id) return;
    if (!isSigningOut(queryClient)) onSessionEnd();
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
