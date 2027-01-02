import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { issues, status } from '../../../testing/issues.ts';
import { archivedProject, mockFetch, openApp, project, readQuery } from '../../../testing/open-app.tsx';
import { answerProjects } from '../../../testing/projects.ts';
import { loadFormattedMarkdown } from '../Markdown/Markdown.tsx';

const fetchMock = mockFetch();

const TODO = status('To do', 'NOT_STARTED', issues(1, 2));
const CANCELED = status('Canceled', 'CANCELED', issues(3));
const OTHER = status('In progress', 'ACTIVE', [{ id: 'LAB-4', title: 'Wire the rack', priority: 'MEDIUM', canDelete: true, assignee: null }]);

beforeAll(loadFormattedMarkdown);
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('sisyphus.project-view.BLDR', 'list');
  Element.prototype.scrollIntoView = vi.fn();
});

function openWithDescription(description: string) {
  const projects = [project('Boulder', 'BLDR'), archivedProject('Homelab', 'LAB')];
  answerProjects(fetchMock, projects, [TODO, CANCELED, OTHER]);
  const answerRest = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url, init) => {
    const { name, variables } = readQuery(init);
    if (name === 'Issue' && (variables as { id: string }).id === 'BLDR-1') {
      return Promise.resolve(Response.json({ data: { issue: { ...TODO.issues[0], description, status: TODO } } }));
    }
    return answerRest?.(url, init) ?? Promise.reject(new Error('Unexpected'));
  });
  openApp('/projects/BLDR/issue/BLDR-1');
}

const panel = (id: string) => screen.findByRole('region', { name: `Issue ${id}` });
const issueRequests = () =>
  fetchMock.mock.calls.filter(([, init]) => readQuery(init).name === 'Issue').map(([, init]) => (readQuery(init).variables as { id: string }).id);

test('sends no requests for 50 linked IDs until someone points at or focuses one', async () => {
  const fifty = Array.from({ length: 50 }, (_, index) => `BLDR-${(index + 10).toString()}`).join(' ');
  openWithDescription(fifty);
  const details = within(await panel('BLDR-1')).getByRole('group', { name: 'Details' });
  const link = await within(details).findByRole('link', { name: 'BLDR-10' });
  expect(within(details).getAllByRole('link')).toHaveLength(50);
  expect(issueRequests()).toEqual(['BLDR-1']);

  act(() => {
    link.focus();
  });
  await waitFor(() => {
    expect(screen.getByRole('tooltip').textContent).toBe('This issue doesn’t exist. It may have been deleted');
  });
  expect(link.getAttribute('aria-describedby')).toBe(screen.getByRole('tooltip').id);
  expect(issueRequests()).toEqual(['BLDR-1', 'BLDR-10']);
});

test('shows the title and status when focusing a link, including a canceled issue', async () => {
  openWithDescription('See BLDR-2 and BLDR-3.');
  const details = within(await panel('BLDR-1')).getByRole('group', { name: 'Details' });
  const openLink = await within(details).findByRole('link', { name: 'BLDR-2' });
  const canceledLink = within(details).getByRole('link', { name: 'BLDR-3' });

  act(() => {
    openLink.focus();
  });
  await waitFor(() => {
    expect(screen.getByRole('tooltip').textContent).toBe('Push 2, To do');
  });

  act(() => {
    canceledLink.focus();
  });
  await waitFor(() => {
    expect(screen.getByRole('tooltip').textContent).toBe('Push 3, Canceled');
  });
  expect(document.querySelector('[data-radix-popper-content-wrapper] .line-through')?.textContent).toBe('Push 3');
});

test('opens an issue of the same project, of an archived one, and a missing one, with Back returning', async () => {
  openWithDescription('See BLDR-2, LAB-4 and BLDR-99.');
  const details = within(await panel('BLDR-1')).getByRole('group', { name: 'Details' });
  fireEvent.click(await within(details).findByRole('link', { name: 'BLDR-2' }));
  await within(await panel('BLDR-2')).findByRole('heading', { name: 'Push 2' });
  expect(window.location.pathname).toBe('/projects/BLDR/issue/BLDR-2');

  window.history.back();
  const backDetails = within(await panel('BLDR-1')).getByRole('group', { name: 'Details' });
  fireEvent.click(await within(backDetails).findByRole('link', { name: 'LAB-4' }));
  await within(await panel('LAB-4')).findByRole('heading', { name: 'Wire the rack' });
  expect(window.location.pathname).toBe('/projects/LAB/issue/LAB-4');

  window.history.back();
  const backAgain = within(await panel('BLDR-1')).getByRole('group', { name: 'Details' });
  fireEvent.click(await within(backAgain).findByRole('link', { name: 'BLDR-99' }));
  await within(await panel('BLDR-99')).findByRole('heading', { name: 'This issue doesn’t exist' });
});
