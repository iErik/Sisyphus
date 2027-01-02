import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { TooltipGroup } from './components/Tooltip/Tooltip.tsx';
import { createAppRouter } from './router.tsx';
import { createApi, ApiContext, useApi } from './utils/api.ts';
import { createDescriptionDrafts, DescriptionDraftsContext } from './utils/description-drafts.ts';
import { clearIssueChanges } from './utils/issue-changes.ts';
import { listenToOtherTabs } from './utils/other-tabs.ts';
import { createQueryClient } from './utils/query-client.ts';
import { guardSession } from './utils/session-guard.ts';
import { sessionQuery, updateAccountHere, type LastSession } from './utils/session.ts';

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
        onNewVisit={(lastSession) => {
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
  /** Starts a new visit, and tells it how the last session in this tab stopped. */
  onNewVisit: (lastSession: LastSession) => void;
}

function Pages({ lastSession, onNewVisit }: PagesProps) {
  const serverApi = useApi();
  const [queryClient] = useState(createQueryClient);
  const [descriptionDrafts] = useState(createDescriptionDrafts);
  const [api] = useState(() =>
    guardSession(serverApi, queryClient, () => {
      clearIssueChanges(queryClient);
      onNewVisit('ended');
    }),
  );
  const [router] = useState(() =>
    createAppRouter({
      api,
      queryClient,
      lastSession,
      onSignOut: () => {
        clearIssueChanges(queryClient);
        onNewVisit('signed-out');
      },
    }),
  );
  // All tabs share one session. Whoever signs in or out in one tab does so in this one too.
  useEffect(
    () =>
      listenToOtherTabs((account) => {
        const session = queryClient.getQueryData(sessionQuery(api).queryKey);
        // A tab of an older version tells only an ID, which has no ID itself, so this tab starts again.
        if (session && (session.account?.id ?? null) === (account && account.id)) {
          if (account) updateAccountHere(queryClient, api, account);
          return;
        }
        // Without an account here, this tab starts again where it is: it was at sign-in, or still
        // waiting to hear who is signed in, and that answer can be out of date.
        clearIssueChanges(queryClient);
        onNewVisit(session?.account ? 'signed-out' : lastSession);
      }),
    [api, queryClient, lastSession, onNewVisit],
  );
  // A page that goes away (including one replaced for another visit) must stop its queue at once.
  useEffect(() => () => {
    clearIssueChanges(queryClient);
  }, [queryClient]);
  return (
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>
        <DescriptionDraftsContext value={descriptionDrafts}>
          <TooltipGroup>
            <RouterProvider router={router} />
          </TooltipGroup>
        </DescriptionDraftsContext>
      </QueryClientProvider>
    </ApiContext>
  );
}
