import { DEFAULT_PORT } from '@sisyphus/shared';
import { z } from 'zod';
import {
  mailVariables,
  readMailSettings,
  requireCompleteMail,
  type MailSettings,
} from '../email/mail-settings.ts';
import { setting } from './optional-setting.ts';

// The one in .env.example. Everyone can read it, so they could sign in as anyone.
const PUBLIC_SECRET = 'not-a-secret-for-development-only';

const addressOrRange = z.union([z.ipv4(), z.ipv6(), z.cidrv4(), z.cidrv6()]);

const variables = z.object({
  DATABASE_URL: z.url({
    protocol: /^postgres(ql)?$/,
    error: 'must be a PostgreSQL address, such as postgres://user:password@host:5432/database',
  }),
  PORT: z
    .string()
    .regex(/^\d+$/, 'must be a port number')
    .transform(Number)
    .refine((port) => port <= 65_535, 'must be between 1 and 65535')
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
  TRUSTED_PROXIES: z
    .string()
    .default('')
    .transform((value) => value.split(',').map((entry) => entry.trim()).filter(Boolean))
    .refine(
      (entries) => entries.every((entry) => addressOrRange.safeParse(entry).success && !isMapped(entry)),
      'must be IP addresses or ranges with commas between them, such as 172.20.0.2, 10.0.0.0/8',
    ),
  SOURCE_URL: setting(
    isPublicAddress,
    'must be the full http or https address of the source code, without a login',
  ),
  WEB_UI_FOLDER: z.string().optional(),
  NODE_ENV: z.string().optional(),
  ...mailVariables,
});

const checkedVariables = variables.superRefine(requireCompleteMail);

/** IPv4 written as IPv6. A range of those would never match, and would be ignored without a word. */
function isMapped(entry: string): boolean {
  return /^[0:]*:ffff:/i.test(entry);
}

/** Whether this address of a website can be shown to everyone, so it can't have a password in it. */
function isPublicAddress(value: string): boolean {
  const url = URL.parse(value);
  return z.url({ protocol: /^https?$/ }).safeParse(value).success && !url?.username && !url?.password;
}

export interface Config {
  databaseUrl: string;
  /** With 0, the system picks a free one. */
  port: number;
  /** Where people open Sisyphus in a browser, written the way browsers send it: without a final slash. */
  publicUrl: string;
  /** Signs session tokens. Changing it signs everyone out. */
  authSecret: string;
  /** The proxies in front of the server, whose word about where a request came from is believed. */
  trustedProxies: string[];
  /** Where the source code of this server is. Missing when nobody changed it. */
  sourceUrl?: string | undefined;
  /** The built web UI to serve. In development there is none, because Vite serves it. */
  webUiFolder?: string | undefined;
  /** Missing when Sisyphus can't send email. */
  mail?: MailSettings | undefined;
  /** Turns on tools that only developers need. */
  isDevelopment: boolean;
}

/** Reads the settings from environment variables. Its errors name the variables, never their values. */
export function readConfig(environment: NodeJS.ProcessEnv): Config {
  const result = checkedVariables.safeParse(environment);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = issue.path.join('.');
      return environment[name] === undefined ? `${name} is missing` : `${name} ${issue.message}`;
    });
    throw new Error(`Invalid configuration: ${problems.join('; ')}`);
  }
  const isDevelopment = result.data.NODE_ENV === 'development';
  if (isDevelopment && result.data.PORT === 0) {
    throw new Error(
      "Invalid configuration: PORT can't be 0 in development, because the server has to know its " +
        'address before it starts',
    );
  }
  if (!isDevelopment && result.data.AUTH_SECRET === PUBLIC_SECRET) {
    throw new Error(
      'Invalid configuration: AUTH_SECRET is the public one from .env.example, which only works in ' +
        "development. To make your own, run: head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \\n'",
    );
  }
  return {
    databaseUrl: result.data.DATABASE_URL,
    port: result.data.PORT,
    publicUrl: result.data.PUBLIC_URL,
    authSecret: result.data.AUTH_SECRET,
    trustedProxies: result.data.TRUSTED_PROXIES,
    sourceUrl: result.data.SOURCE_URL,
    webUiFolder: result.data.WEB_UI_FOLDER,
    mail: readMailSettings(result.data),
    isDevelopment,
  };
}
