import type { QueryClient } from '@tanstack/react-query';
import { RequestError, type Api } from './api.ts';
import { sessionCheckQuery, sessionQuery, SIGN_OUT_KEY } from './session.ts';

/**
 * The API for the pages of one session. When the server refuses a request because nobody is signed in,
 * this asks who is signed in now, before the page gets to see the error. If that has changed, it
 * reports that the session ended. The request then never answers, because its page is about to go.
 */
export function guardSession(api: Api, queryClient: QueryClient, onSessionEnd: () => void): Api {
  /** Whether someone else is signed in now, or nobody. Without an answer, the session goes on. */
  const hasChanged = async () => {
    const before = queryClient.getQueryData(sessionQuery(api).queryKey);
    try {
      const now = await queryClient.query(sessionCheckQuery(api));
      return now.account?.id !== before?.account?.id;
    } catch {
      return false;
    }
  };
  const isPageGoing = async () => {
    const isChanged = await hasChanged();
    const signingOut = findSigningOut(queryClient);
    // Whoever signs out knows that the session ends. If that fails, they see why the request did too.
    if (signingOut) return signingOut;
    if (isChanged) onSessionEnd();
    return isChanged;
  };
  return {
    ...api,
    // The other addresses don't need a session, and signing out has to be able to finish.
    query: async (document, variables, signal) => {
      try {
        return await api.query(document, variables, signal);
      } catch (error) {
        const isRefused = error instanceof RequestError && error.code === 'NOT_SIGNED_IN';
        if (isRefused && (await isPageGoing())) return new Promise<never>(() => undefined);
        throw error;
      }
    },
  };
}

/** Waits for signing out, if someone is doing that now, and gives whether it worked. */
function findSigningOut(queryClient: QueryClient): Promise<boolean> | undefined {
  const mutations = queryClient.getMutationCache();
  const signOut = mutations.find({ mutationKey: SIGN_OUT_KEY, status: 'pending' });
  if (!signOut) return undefined;
  return new Promise((resolve) => {
    const stop = mutations.subscribe(() => {
      if (signOut.state.status === 'pending') return;
      stop();
      resolve(signOut.state.status === 'success');
    });
  });
}
