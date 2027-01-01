import { lexicographicSortSchema, printSchema } from 'graphql';
import { builder } from './builder.ts';

// Each feature adds its types and fields when it's imported.
import '../accounts/accounts-schema.ts';
import '../email/link-emails-schema.ts';
import '../invites/invites-schema.ts';
import '../issues/issues-schema.ts';
import '../personal-settings/personal-settings-schema.ts';
import '../project-settings/link-settings-schema.ts';
import '../project-settings/project-settings-schema.ts';
import '../project-settings/status-settings-schema.ts';
import '../projects/projects-schema.ts';
import '../reset-links/reset-links-schema.ts';
import '../server-info/server-info-schema.ts';

builder.queryType();
builder.mutationType();

/** The public API. */
export const schema = builder.toSchema();

/** The public API as text, which clients generate their types from. */
export const schemaText = `${printSchema(lexicographicSortSchema(schema))}\n`;

export const SCHEMA_FILE = new URL('../../schema.graphql', import.meta.url);
