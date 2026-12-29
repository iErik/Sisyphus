import { expect, type Page } from '@playwright/test';
import { post } from './accounts.ts';

/** Creates a project, as the admin who is signed in. */
export async function createProject(page: Page, name: string, prefix: string): Promise<void> {
  const query = `mutation ($name: String!, $prefix: String!) {
    createProject(name: $name, prefix: $prefix, color: GREEN) { id }
  }`;
  expect(await post(page, '/graphql', { query, variables: { name, prefix } })).toHaveProperty('data.createProject.id');
}
