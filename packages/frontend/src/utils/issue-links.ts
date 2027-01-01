import { ISSUE_PREFIX_LIMITS } from '@sisyphus/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApi } from './api.ts';
import { projectsQuery } from './projects.ts';

const { min, max } = ISSUE_PREFIX_LIMITS;
const DOMAIN_LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?';
const DOMAIN_ENDING = '(?:[A-Za-z]{2,}|[Xx][Nn]--[A-Za-z0-9-]+)';
const BARE_WEB_ADDRESS = String.raw`(?<![\p{L}\p{N}_.-])(?:${DOMAIN_LABEL}\.)+${DOMAIN_ENDING}(?::\d{1,5})?(?:[/?#]\S*|(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}_-]))`;
// Skips web addresses regardless of case, then matches an uppercase issue ID on its own.
const ISSUE_ID_OR_WEB_ADDRESS = new RegExp(
  `[Hh][Tt][Tt][Pp][Ss]?:\\/\\/\\S+|[Ww][Ww][Ww]\\.\\S+|${BARE_WEB_ADDRESS}|(?<![\\p{L}\\p{N}_/-])([A-Z][A-Z0-9]{${(min - 1).toString()},${(max - 1).toString()}}-[1-9]\\d{0,8})(?![\\p{L}\\p{N}_@-])`,
  'gu',
);

export type TextPart = { kind: 'text'; text: string } | { kind: 'issue'; id: string };

/** Splits a text into plain parts and IDs of existing projects. Keeps everything else as it is. */
export function splitIssueIds(text: string, prefixes: ReadonlySet<string>): TextPart[] {
  if (prefixes.size === 0 || !text.includes('-')) return [{ kind: 'text', text }];
  const parts: TextPart[] = [];
  let start = 0;
  for (const match of text.matchAll(ISSUE_ID_OR_WEB_ADDRESS)) {
    const id = match[1];
    if (!id) continue;
    const prefix = id.slice(0, id.indexOf('-'));
    if (!prefixes.has(prefix)) continue;
    if (match.index > start) parts.push({ kind: 'text', text: text.slice(start, match.index) });
    parts.push({ kind: 'issue', id });
    start = match.index + id.length;
  }
  if (start === 0) return [{ kind: 'text', text }];
  if (start < text.length) parts.push({ kind: 'text', text: text.slice(start) });
  return parts;
}

const EMPTY: ReadonlySet<string> = new Set();

/** The prefixes of every project the person can see, also the archived ones. */
export function useProjectPrefixes(): ReadonlySet<string> {
  const { data } = useQuery(projectsQuery(useApi()));
  return useMemo(() => (data ? new Set(data.map(({ prefix }) => prefix)) : EMPTY), [data]);
}
