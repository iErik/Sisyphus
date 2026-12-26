import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router';
import { TopBar } from './components/TopBar/TopBar.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { LoadErrorPage } from './pages/LoadError/LoadErrorPage.tsx';
import { NotFoundPage } from './pages/NotFound/NotFoundPage.tsx';
import { SetupPage } from './pages/Setup/SetupPage.tsx';
import type { Api } from './utils/api.ts';
import { setupQuery } from './utils/setup.ts';

interface RouterContext {
  api: Api;
  queryClient: QueryClient;
}

/** Opens another page instead. `redirect` throws here, which its type doesn't say. */
function goTo(to: '/' | '/setup'): never {
  return redirect({ to, replace: true, throw: true }) as never;
}

const rootRoute = createRootRouteWithContext<RouterContext>()();

// Everything with the top bar. The router waits for `beforeLoad`, so no wrong page shows up first.
const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'app',
  component: () => (
    <>
      <TopBar />
      <main className="px-6 py-3.5">
        <Outlet />
      </main>
    </>
  ),
  beforeLoad: async ({ context: { api, queryClient } }) => {
    const { needed } = await queryClient.query(setupQuery(api));
    if (needed) goTo('/setup');
  },
});

const homeRoute = createRoute({ getParentRoute: () => appRoute, path: '/', component: HomePage });

const unknownRoute = createRoute({
  getParentRoute: () => appRoute,
  path: '$',
  component: NotFoundPage,
});

const setupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/setup',
  component: SetupPage,
  beforeLoad: async ({ context: { api, queryClient } }) => {
    const setup = await queryClient.query(setupQuery(api));
    if (!setup.needed) goTo('/');
    return { publicUrl: setup.publicUrl };
  },
});

const routeTree = rootRoute.addChildren([
  appRoute.addChildren([homeRoute, unknownRoute]),
  setupRoute,
]);

export function createAppRouter(context: RouterContext) {
  return createRouter({ routeTree, context, defaultErrorComponent: LoadErrorPage });
}

// Lets TypeScript check the address of every link.
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
