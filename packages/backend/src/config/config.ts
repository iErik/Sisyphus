import { DEFAULT_PORT } from '@sisyphus/shared';
import { z } from 'zod';

const variables = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a PostgreSQL address, such as postgres://user:password@host:5432/database',
  }),
  PORT: z
    .string()
    .regex(/^\d+$/, 'must be a port number')
    .transform(Number)
    .refine((port) => port >= 1 && port <= 65_535, 'must be between 1 and 65535')
    .default(DEFAULT_PORT),
  PUBLIC_URL: z.string().transform((value, context) => {
    const url = URL.parse(value);
    const isWebsite = url?.protocol === 'http:' || url?.protocol === 'https:';
    // Refuses a path instead of dropping it, because Sisyphus can't run below one.
    if (url && isWebsite && url.href === `${url.origin}/`) return url.origin;
    context.addIssue(
      'must be the address where people open Sisyphus, without a path, such as https://sisyphus.example.com',
    );
    return z.NEVER;
  }),
  AUTH_SECRET: z.string().min(32, 'must have at least 32 characters'),
  NODE_ENV: z.string().optional(),
});

export interface Config {
  databaseUrl: string;
  port: number;
  /** Where people open Sisyphus in a browser, written the way browsers send it: without a final slash. */
  publicUrl: string;
  /** Signs session tokens. Changing it signs everyone out. */
  authSecret: string;
  /** Turns on tools that only developers need. */
  isDevelopment: boolean;
}

/** Reads the settings from environment variables. Its errors name the variables, never their values. */
export function readConfig(environment: NodeJS.ProcessEnv): Config {
  const result = variables.safeParse(environment);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join('.');
      return environment[name] === undefined ? `${name} is missing` : `${name} ${issue.message}`;
    });
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  return {
    databaseUrl: result.data.DATABASE_URL,
    port: result.data.PORT,
    publicUrl: result.data.PUBLIC_URL,
    authSecret: result.data.AUTH_SECRET,
    isDevelopment: result.data.NODE_ENV === 'development',
  };
}
