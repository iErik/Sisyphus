import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { createAppRouter } from './router.tsx';
import { createApi, ApiContext, useApi } from './utils/api.ts';
import { createQueryClient } from './utils/query-client.ts';

interface AppProps {
  /** Where the Sisyphus server is, such as https://sisyphus.example.com. */
  serverAddress: string;
}

export function App({ serverAddress }: AppProps) {
  const [api] = useState(() => createApi(serverAddress));
  const [endedSessions, setEndedSessions] = useState(0);
  return (
    <ApiContext value={api}>
      {/* A new key throws away every page and the cache, so nobody sees someone else's data. */}
      <Pages
        key={endedSessions}
        hasSessionEnded={endedSessions > 0}
        onSessionEnd={() => {
          setEndedSessions((count) => count + 1);
        }}
      />
    </ApiContext>
  );
}

interface PagesProps {
  hasSessionEnded: boolean;
  onSessionEnd: () => void;
}

function Pages({ hasSessionEnded, onSessionEnd }: PagesProps) {
  const api = useApi();
  const [queryClient] = useState(() => createQueryClient(api, onSessionEnd));
  const [router] = useState(() => createAppRouter({ api, queryClient, hasSessionEnded }));
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}
