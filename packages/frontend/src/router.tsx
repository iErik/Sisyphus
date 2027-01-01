import { isIssuePrefix } from '@sisyphus/shared';
import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  useRouteContext,
} from '@tanstack/react-router';
import { ProjectLayout } from './components/ProjectLayout/ProjectLayout.tsx';
import { TopBar } from './components/TopBar/TopBar.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { CheckingInvite, InvitePage } from './pages/Invite/InvitePage.tsx';
import { LoadErrorPage } from './pages/LoadError/LoadErrorPage.tsx';
import { MembersPage } from './pages/Members/MembersPage.tsx';
import { NotFoundPage } from './pages/NotFound/NotFoundPage.tsx';
import { ProjectPage } from './pages/Project/ProjectPage.tsx';
import { ProjectSettingsPage } from './pages/ProjectSettings/ProjectSettingsPage.tsx';
import { CheckingResetLink, ResetPage } from './pages/Reset/ResetPage.tsx';
import { SettingsPage } from './pages/Settings/SettingsPage.tsx';
import { SetupPage } from './pages/Setup/SetupPage.tsx';
import { SignInPage } from './pages/SignIn/SignInPage.tsx';
import type { Api } from './utils/api.ts';
import { checkLink } from './utils/links.ts';
import { readIssueId } from './utils/issue.ts';
import { inProject } from './utils/projects.ts';
import { readReturnAddress } from './utils/return-address.ts';
import { sessionQuery, useAccount, type Account, type LastSession } from './utils/session.ts';
import { setupQuery } from './utils/setup.ts';

interface RouterContext {
  api: Api;
  queryClient: QueryClient;
  lastSession: LastSession;
  onSignOut: () => void;
}

/** Where someone belongs: setting up a new server, signing in, or in the app. */
type Place = { name: 'setup'; publicUrl: string } | { name: 'sign-in' } | { name: 'app'; account: Account };

async function findPlace({ api, queryClient }: RouterContext): Promise<Place> {
  const { account } = await queryClient.query(sessionQuery(api));
  if (account) return { name: 'app', account };
  const setup = await queryClient.query(setupQuery(api));
  return setup.needed ? { name: 'setup', publicUrl: setup.publicUrl } : { name: 'sign-in' };
}

/**
 * Opens another page instead, so that Back skips this one. `redirect` throws here, which its type
 * doesn't say.
 */
function goTo(href: string): never {
  return redirect({ href, throw: true }) as never;
}

const rootRoute = createRootRouteWithContext<RouterContext>()();

// Everything that needs an account, with the top bar. The router waits for `beforeLoad`, so no wrong
// page shows up first.
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: AppLayout,
  beforeLoad: async ({ context, location }) => {
    const place = await findPlace(context);
    if (place.name === 'setup') goTo('/setup');
    if (place.name === 'sign-in') {
      // The next person shouldn't get the page of someone who signed out. Otherwise, this leaves out
      // what's after the `#`, which can be a secret: the server gets to see the address of the
      // sign-in page.
      const wanted =
        context.lastSession === 'signed-out' ? '/' : readReturnAddress(location.href);
      goTo(wanted === '/' ? '/sign-in' : `/sign-in?return=${encodeURIComponent(wanted)}`);
    }
  },
});

function AppLayout() {
  const account = useAccount();
  const { onSignOut } = useRouteContext({ from: '/app' });
  return (
    <>
      <TopBar account={account} onSignOut={onSignOut} />
      <main className="px-6 py-3.5">
        <Outlet />
      </main>
    </>
  );
}

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: HomePage });

const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/projects/$prefix',
  component: ProjectLayout,
  // One address for each project, however someone typed it.
  beforeLoad: ({ params: { prefix }, location }) => {
    const capitals = prefix.toUpperCase();
    if (isIssuePrefix(prefix) && prefix !== capitals) goTo(inProject(location.href, capitals));
  },
});

// Stays as it is while someone opens and closes issues.
const projectPageRoute = createRoute({ getParentRoute: () => projectRoute, id: 'issues', component: ProjectPage });

const noIssueRoute = createRoute({ getParentRoute: () => projectPageRoute, path: '/' });

const issueRoute = createRoute({
  getParentRoute: () => projectPageRoute,
  path: '/issue/$id',
  validateSearch: ({ expanded }: { expanded?: unknown }) => (expanded === true ? { expanded: true } : {}),
  // An ID says which project it belongs to, because no prefix changes while there are issues.
  beforeLoad: ({ params: { prefix, id }, location }) => {
    const wanted = readIssueId(id);
    if (!wanted || (wanted.id === id && wanted.prefix === prefix)) return;
    goTo(location.href.replace(/^[^?#]*/, `/projects/${wanted.prefix}/issue/${wanted.id}`));
  },
});

const projectSettingsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/settings',
  component: ProjectSettingsPage,
});

const membersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/members',
  component: MembersPage,
  // Whether the window for inviting someone is open, so that other pages can lead straight to it.
  validateSearch: ({ invite }: { invite?: unknown }) => (invite === true ? { invite } : {}),
});

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '/settings',
  component: SettingsPage,
});

const unknownRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '$',
  component: NotFoundPage,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupPage,
  beforeLoad: async ({ context }) => {
    const place = await findPlace(context);
    if (place.name !== 'setup') goTo('/');
    return { publicUrl: place.publicUrl };
  },
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sign-in',
  component: SignInPage,
  validateSearch: (search: { return?: unknown }) =>
    search.return === undefined ? {} : { return: readReturnAddress(search.return) },
  beforeLoad: async ({ context, search }) => {
    const place = await findPlace(context);
    if (place.name === 'setup') goTo('/setup');
    if (place.name === 'app') goTo(search.return ?? '/');
  },
});

// These two work with and without an account. The token stays in the address until it's used, so that
// reloading the page works.
const inviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/invite',
  component: InvitePage,
  pendingComponent: CheckingInvite,
  pendingMs: 500,
  beforeLoad: async ({ context, location }) => {
    const account = await findAccount(context);
    return { account, link: await checkLink(context.api, 'invite', location.hash) };
  },
});

const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset',
  component: ResetPage,
  pendingComponent: CheckingResetLink,
  pendingMs: 500,
  beforeLoad: async ({ context, location }) => {
    const account = await findAccount(context);
    // The page saves with the token that was checked, so that the email it shows is always the right one.
    const token = location.hash;
    return { account, token, link: await checkLink(context.api, 'reset-link', token) };
  },
});

/** Whoever is signed in, if anyone is. A server without accounts leads to setup. */
async function findAccount(context: RouterContext): Promise<Account | null> {
  const place = await findPlace(context);
  if (place.name === 'setup') goTo('/setup');
  return place.name === 'app' ? place.account : null;
}

const routeTree = rootRoute.addChildren([
  appRoute.addChildren([
    homeRoute,
    projectRoute.addChildren([projectPageRoute.addChildren([noIssueRoute, issueRoute]), projectSettingsRoute]),
    membersRoute,
    settingsRoute,
    unknownRoute,
  ]),
  setupRoute,
  signInRoute,
  inviteRoute,
  resetRoute,
]);

export function createAppRouter(context: RouterContext) {
  return createRouter({ routeTree, context, defaultErrorComponent: LoadErrorPage });
}

// Lets TypeScript check the address of every link.
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
  interface HistoryState {
    /** For sign-in, after someone used a reset link. Unlike the address, a link can't set this. */
    isPasswordChanged?: boolean;
  }
}
