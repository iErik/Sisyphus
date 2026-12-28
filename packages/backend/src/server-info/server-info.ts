import backend from '../../package.json' with { type: 'json' };

const ORIGINAL_SOURCE_URL = 'https://github.com/iErik/Sisyphus';

export interface ServerInfo {
  version: string;
  sourceUrl: string;
}

/** Someone who runs a modified version says where its source code is. Otherwise it's the original. */
export function getServerInfo(sourceUrl = ORIGINAL_SOURCE_URL): ServerInfo {
  return { version: backend.version, sourceUrl };
}
