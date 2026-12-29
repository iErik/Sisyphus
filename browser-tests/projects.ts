import { expect, type Page } from '@playwright/test';
import { post } from './accounts.ts';

/** Creates a project, as the admin who is signed in. */
export async function createProject(page: Page, name: string, prefix: string): Promise<void> {
  const query = `mutation ($name: String!, $prefix: String!) {
    createProject(name: $name, prefix: $prefix, color: GREEN) { id }
  }`;
  expect(await post(page, '/graphql', { query, variables: { name, prefix } })).toHaveProperty('data.createProject.id');
}

/** Creates an issue at the top of its status, or of the project's first one, and returns its ID. */
export async function createIssue(page: Page, project: string, title: string, status?: string): Promise<string> {
  const query = `mutation ($project: String!, $title: String!, $status: ID) {
    createIssue(project: $project, title: $title, status: $status) { id }
  }`;
  const answer = await post(page, '/graphql', { query, variables: { project, title, status } });
  return (answer as { data: { createIssue: { id: string } } }).data.createIssue.id;
}
