import { z } from 'zod';

export interface MailSettings {
  host: string;
  port: number;
  /** Left out for a mail server that doesn't ask who is sending. */
  login?: { user: string; password: string } | undefined;
  /** The address that emails come from. */
  from: string;
  /** Without it, anyone on the way to the mail server can read the password and the emails. */
  encrypted: boolean;
}

/** Docker Compose passes a setting that nobody filled in as an empty text, so that counts as not set. */
const optional = z
  .string()
  .optional()
  .transform((value) => value || undefined);

/** A setting that can be left out, and otherwise has to be valid. */
export const setting = (isValid: (value: string) => boolean, message: string) =>
  optional.refine((value) => value === undefined || isValid(value), message);

/** The environment variables for sending email. */
export const mailVariables = {
  SMTP_HOST: setting(
    (value) => /^[\w.-]+$/.test(value) || z.ipv6().safeParse(value).success,
    'must be the name or IP address of a mail server, without a port',
  ),
  SMTP_PORT: setting(
    (value) => /^\d{1,5}$/.test(value) && Number(value) >= 1 && Number(value) <= 65_535,
    'must be a port number',
  ),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  // Also keeps out anything but ASCII, which some versions of Nodemailer are very slow to read.
  SMTP_FROM: setting(
    (value) => z.email().safeParse(value).success,
    'must be one email address without a name, such as sisyphus@example.com',
  ),
  SMTP_ENCRYPTION: setting((value) => value === 'on' || value === 'off', 'must be on or off'),
};

type Name = keyof typeof mailVariables;
type MailVariables = Record<Name, string | undefined>;

/** Reports the settings that aren't set, although others need them. */
export function requireCompleteMail(values: MailVariables, context: z.RefinementCtx): void {
  const needed: Name[] = [];
  const names = Object.keys(mailVariables) as Name[];
  if (names.some((name) => values[name])) needed.push('SMTP_HOST', 'SMTP_FROM');
  if (values.SMTP_USER) needed.push('SMTP_PASSWORD');
  if (values.SMTP_PASSWORD) needed.push('SMTP_USER');
  for (const name of needed.filter((name) => !values[name])) {
    context.addIssue({ code: 'custom', path: [name], message: 'is empty, but the other SMTP settings need it' });
  }
}

/** Gives nothing if the server has no settings for email. */
export function readMailSettings(values: MailVariables): MailSettings | undefined {
  const { SMTP_HOST: host, SMTP_FROM: from, SMTP_USER: user, SMTP_PASSWORD: password } = values;
  if (!host || !from) return undefined;
  return {
    host,
    port: Number(values.SMTP_PORT ?? 587),
    login: user && password ? { user, password } : undefined,
    from,
    encrypted: values.SMTP_ENCRYPTION !== 'off',
  };
}
