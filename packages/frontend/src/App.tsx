import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useState } from 'react';
import { createAppRouter } from './router.tsx';
import { createApi, ApiContext } from './utils/api.ts';

interface AppProps {
  /** Where the Sisyphus server is, such as https://sisyphus.example.com. */
  serverAddress: string;
}

function createQueryClient(): QueryClient {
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

export function App({ serverAddress }: AppProps) {
  const [api] = useState(() => createApi(serverAddress));
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(() => createAppRouter({ api, queryClient }));
  return (
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ApiContext>
  );
}
