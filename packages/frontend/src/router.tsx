import { createRootRoute, createRoute, createRouter, Outlet } from '@tanstack/react-router';
import { TopBar } from './components/TopBar/TopBar.tsx';
import { HomePage } from './pages/Home/HomePage.tsx';
import { NotFoundPage } from './pages/NotFound/NotFoundPage.tsx';

const rootRoute = createRootRoute({
  component: () => (
    <>
      <TopBar />
      <main className="px-6 py-3.5">
        <Outlet />
      </main>
    </>
  ),
  notFoundComponent: NotFoundPage,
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
