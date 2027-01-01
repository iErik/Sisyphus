// The small version of Zod, because the web UI downloads this too.
import { z } from 'zod/mini';
import { ONE_LINE } from './one-line.ts';

declare class URL {
  constructor(input: string);
  readonly protocol: string;
  readonly host: string;
  readonly hostname: string;
  readonly username: string;
  readonly password: string;
}

export const PROJECT_LINK_LIMITS = { name: { max: 100 }, url: { max: 2000 }, perProject: 20 };
const WEB_SCHEME = /^https?:\/\//i;
const ANY_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const DOTTED_HOST_WITH_PORT = /^[^/:?#]+\.[^/:?#]+:\d+(?:[/?#]|$)/;

/** Checks a web address and adds `https://` when it has no scheme. Returns `null` if invalid. */
export function normalizeProjectLinkUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || !ONE_LINE.test(trimmed)) return null;
  const hasScheme = WEB_SCHEME.test(trimmed);
  if (!hasScheme && (trimmed.startsWith('/') || (ANY_SCHEME.test(trimmed) && !DOTTED_HOST_WITH_PORT.test(trimmed)))) return null;
  const candidate = hasScheme ? trimmed.replace(WEB_SCHEME, (s) => s.toLowerCase()) : `https://${trimmed}`;
  const authority = candidate.slice(candidate.indexOf('://') + 3).split(/[/?#]/, 1)[0] ?? '';
  if (candidate.length > PROJECT_LINK_LIMITS.url.max || !authority || authority.includes('@')) return null;
  try {
    const { protocol, hostname, username, password } = new URL(candidate);
    if ((protocol !== 'http:' && protocol !== 'https:') || !hostname || username || password) return null;
    if (!hasScheme && (!hostname.includes('.') || hostname.startsWith('.') || hostname.endsWith('.') || hostname.includes('..'))) return null;
    return candidate;
  } catch {
    return null;
  }
}

export const projectLinkHost = (address: string) => {
  try { return new URL(address).host; } catch { return address; }
};

const linkUrl = z.pipe(
  z.string().check(z.trim(), z.minLength(1), z.refine((v) => normalizeProjectLinkUrl(v) !== null)),
  z.transform((v) => normalizeProjectLinkUrl(v) ?? v),
);
export const projectLinkDetails = z.object({
  url: linkUrl,
  name: z.nullish(z.string().check(z.trim(), z.maxLength(PROJECT_LINK_LIMITS.name.max), z.regex(ONE_LINE))),
});
export type ProjectLinkDetails = z.infer<typeof projectLinkDetails>;
export const projectLinkChanges = z.partial(projectLinkDetails);
