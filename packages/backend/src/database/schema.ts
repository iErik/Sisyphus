// Every table, so that `pnpm db:generate` can find them. Each feature defines its own tables in its
// folder, and this file exports them again.
export * from '../accounts/accounts-tables.ts';
export * from '../email/link-emails-tables.ts';
export * from '../invites/invites-tables.ts';
export * from '../issues/issues-tables.ts';
export * from '../projects/projects-tables.ts';
export * from '../reset-links/reset-links-tables.ts';
