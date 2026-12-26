import {
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
} from '@tanstack/react-router';
import { HomePage } from './home/home-page.tsx';
import { TopBar } from './top-bar.tsx';

const rootRoute = createRootRoute({
  component: () => (
    <>
      <TopBar />
      <main className="px-6 py-3.5">
        <Outlet />
      </main>
    </>
  ),
  notFoundComponent: () => (
    <>
      <h1 className="font-semibold">Page not found</h1>
      <p className="text-muted">
        Nothing is at this address.{' '}
        <Link to="/" className="text-primary underline">
          Go to the start page
        </Link>
      </p>
    </>
  ),
});

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: HomePage });

const routeTree = rootRoute.addChildren([homeRoute]);

export function createAppRouter() {
  return createRouter({ routeTree });
}

// Lets TypeScript check the address of every link.
declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
