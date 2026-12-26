import backend from '../../package.json' with { type: 'json' };

export interface ServerInfo {
  version: string;
}

export function getServerInfo(): ServerInfo {
  return { version: backend.version };
}
