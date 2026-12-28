import { FOR_ANYONE } from '../graphql/access.ts';
import { builder } from '../graphql/builder.ts';
import { getServerInfo, type ServerInfo } from './server-info.ts';

const Server = builder.objectRef<ServerInfo>('Server').implement({
  description: 'The Sisyphus server that answers.',
  fields: (t) => ({
    version: t.exposeString('version', {
      extensions: FOR_ANYONE,
      description: 'Its version, for checking whether a client can work with it.',
    }),
    sourceUrl: t.exposeString('sourceUrl', {
      extensions: FOR_ANYONE,
      description: 'The web address of its source code.',
    }),
  }),
});

builder.queryField('server', (t) =>
  t.field({
    extensions: FOR_ANYONE,
    type: Server,
    resolve: (_, _arguments, { sourceUrl }) => getServerInfo(sourceUrl),
  }),
);
