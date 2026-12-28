import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { vi } from 'vitest';
import { ApiContext, type Api } from '../utils/api.ts';

/** Renders something that asks whether the server can send email. An error is the server's answer too. */
export function renderWithEmail(
  children: ReactNode,
  canEmailLinks: boolean | Error,
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  const answer = canEmailLinks instanceof Error ? Promise.reject(canEmailLinks) : Promise.resolve({ canEmailLinks });
  const query = vi.fn(() => answer);
  render(
    <QueryClientProvider client={queryClient}>
      <ApiContext value={{ query } as unknown as Api}>{children}</ApiContext>
    </QueryClientProvider>,
  );
  return queryClient;
}
