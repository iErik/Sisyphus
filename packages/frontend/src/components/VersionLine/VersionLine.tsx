import type { ComponentProps } from 'react';
import type { ServerInfo } from '../../utils/server-info.ts';

interface VersionLineProps extends Omit<ComponentProps<'a'>, 'children' | 'href' | 'target' | 'rel'> {
  server: ServerInfo;
}

/** The server's version and a link to its source code, as one link, because menus can't hold loose text. */
export function VersionLine({ server, ...link }: VersionLineProps) {
  return (
    // The address of our page can hold a secret token, so the other site learns nothing about it.
    <a {...link} href={server.sourceUrl} target="_blank" rel="noopener noreferrer">
      Sisyphus {server.version} · <span className="underline">Source code</span>{' '}
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}
