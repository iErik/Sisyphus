import { expect, type Page, type Route } from '@playwright/test';
import { post } from './accounts.ts';

/** Creates a project, as the admin who is signed in. */
export async function createProject(page: Page, name: string, prefix: string): Promise<void> {
  const query = `mutation ($name: String!, $prefix: String!) {
    createProject(name: $name, prefix: $prefix, color: GREEN) { id }
  }`;
  expect(await post(page, '/graphql', { query, variables: { name, prefix } })).toHaveProperty('data.createProject.id');
}

/** Adds an active status, last in its category. */
export async function createStatus(page: Page, prefix: string, name: string, color?: string): Promise<void> {
  const ask = 'query ($prefix: String!) { project(prefix: $prefix) { id } }';
  const { data } = (await post(page, '/graphql', { query: ask, variables: { prefix } })) as { data: { project: { id: string } } };
  const query = `mutation ($project: ID!, $name: String!, $color: StatusColor) {
    addStatus(projectId: $project, category: ACTIVE, name: $name, color: $color) { id }
  }`;
  const answer = await post(page, '/graphql', { query, variables: { project: data.project.id, name, color } });
  expect(answer).toHaveProperty('data.addStatus.id');
}

/** Creates an issue at the top of the project's first status, or of the one with this name. */
export async function createIssue(page: Page, prefix: string, title: string, statusName?: string, description?: string): Promise<void> {
  const ask = 'query ($prefix: String!) { project(prefix: $prefix) { statuses { id name } } }';
  const { data } = (await post(page, '/graphql', { query: ask, variables: { prefix } })) as {
    data: { project: { statuses: { id: string; name: string }[] } };
  };
  const status = data.project.statuses.find(({ name }) => name === statusName)?.id;
  const query = `mutation ($project: String!, $title: String!, $status: ID, $description: String) {
    createIssue(project: $project, title: $title, status: $status, description: $description) { id }
  }`;
  const answer = await post(page, '/graphql', { query, variables: { project: prefix, title, status, description } });
  expect(answer).toHaveProperty('data.createIssue.id');
}

export const internalServerError = { errors: [{ message: 'Something went wrong.', extensions: { code: 'INTERNAL_SERVER_ERROR' } }] };
/** Makes MoreIssues queries fail, unless `handle` answers them instead. */
export async function interceptMoreIssues(page: Page, handle?: (count: number, route: Route) => Promise<void>): Promise<void> {
  let count = 0;
  await page.route('**/graphql', async (route) => {
    const { query } = route.request().postDataJSON() as { query: string };
    if (!query.includes('MoreIssues')) return route.continue();
    count += 1;
    return handle ? handle(count, route) : route.fulfill({ json: internalServerError });
  });
}
