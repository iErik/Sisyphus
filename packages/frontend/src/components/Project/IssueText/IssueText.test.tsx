import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { archivedProject, project } from '../../../testing/open-app.tsx';
import { ApiContext, createApi } from '../../../utils/api.ts';
import { PROJECTS_KEY } from '../../../utils/projects.ts';
import { createQueryClient } from '../../../utils/query-client.ts';
import { TooltipGroup } from '../../Tooltip/Tooltip.tsx';
import { IssueText } from './IssueText.tsx';

afterEach(cleanup);

function show(text: string) {
  const queryClient = createQueryClient();
  queryClient.setQueryData(PROJECTS_KEY, [project('Sisyphus', 'SIS'), archivedProject('Homelab', 'LAB')]);
  const root = createRootRoute({ component: () => <IssueText text={text} /> });
  const issue = createRoute({ getParentRoute: () => root, path: '/projects/$prefix/issue/$id' });
  const router = createRouter({ routeTree: root.addChildren([issue]), history: createMemoryHistory({ initialEntries: ['/'] }) });
  return render(
    <ApiContext value={createApi('https://sisyphus.example.com')}>
      <QueryClientProvider client={queryClient}>
        <TooltipGroup>
          <RouterProvider router={router} />
        </TooltipGroup>
      </QueryClientProvider>
    </ApiContext>,
  );
}

test('links IDs of active and archived projects in plain text, and leaves everything else alone', async () => {
  show('Duplicate of SIS-12. See example.com/?id=SIS-9 and LAB-4. Not UTF-8, sis-12, XSIS-12, SIS-012 or https://example.com/SIS-9.');
  const links = await screen.findAllByRole<HTMLAnchorElement>('link');
  expect(links.map(({ textContent, pathname }) => [textContent, pathname])).toEqual([
    ['SIS-12', '/projects/SIS/issue/SIS-12'],
    ['LAB-4', '/projects/LAB/issue/LAB-4'],
  ]);
});
