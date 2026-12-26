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
  NODE_ENV: z.string().optional(),
});

export interface Config {
  databaseUrl: string;
  port: number;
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
    isDevelopment: result.data.NODE_ENV === 'development',
  };
}
