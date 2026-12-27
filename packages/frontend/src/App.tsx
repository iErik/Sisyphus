import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { createAppRouter } from './router.tsx';
import { createApi, ApiContext, useApi } from './utils/api.ts';
import { listenToOtherTabs } from './utils/other-tabs.ts';
import { createQueryClient } from './utils/query-client.ts';
import { sessionQuery, type LastSession } from './utils/session.ts';

interface AppProps {
  /** Where the Sisyphus server is, such as https://sisyphus.example.com. */
  serverAddress: string;
}

export function App({ serverAddress }: AppProps) {
  const [api] = useState(() => createApi(serverAddress));
  const [visit, setVisit] = useState<Visit>({ number: 1, lastSession: 'none' });
  return (
    <ApiContext value={api}>
      {/* A new key throws away every page and the cache, so nobody sees someone else's data. */}
      <Pages
        key={visit.number}
        lastSession={visit.lastSession}
        onSessionStop={(lastSession) => {
          // An answer that arrives late can't reload the page of the next person.
          setVisit((current) =>
            current === visit ? { number: visit.number + 1, lastSession } : current,
          );
        }}
      />
    </ApiContext>
  );
}

/** The time in which at most one person is signed in. */
interface Visit {
  number: number;
  lastSession: LastSession;
}

interface PagesProps {
  lastSession: LastSession;
  /** Says how the session of this visit stopped. */
  onSessionStop: (lastSession: LastSession) => void;
}

function Pages({ lastSession, onSessionStop }: PagesProps) {
  const api = useApi();
  const [queryClient] = useState(() =>
    createQueryClient(api, () => {
      onSessionStop('ended');
    }),
  );
  const [router] = useState(() =>
    createAppRouter({
      api,
      queryClient,
      lastSession,
      onSignOut: () => {
        onSessionStop('signed-out');
      },
    }),
  );
  // All tabs share one session. Whoever signs in or out in one tab does so in this one too.
  useEffect(
    () =>
      listenToOtherTabs((accountId) => {
        const session = queryClient.getQueryData(sessionQuery(api).queryKey);
        if (session && (session.account?.id ?? null) === accountId) return;
        // Without an account here, this tab starts again where it is: it was at sign-in, or still
        // waiting to hear who is signed in, and that answer can be out of date.
        onSessionStop(session?.account ? 'signed-out' : lastSession);
      }),
    [api, queryClient, lastSession, onSessionStop],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
