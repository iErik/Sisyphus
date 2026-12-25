import { once } from 'node:events';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

type Mode = 'open' | 'refusing' | 'hanging';

/** Stands between the server and its database, so that a test can cut or freeze the connection. */
export async function startInterruptibleProxy(databaseUrl: string) {
  const target = new URL(databaseUrl);
  const sockets = new Set<Socket>();
  let mode: Mode = 'open';

  const proxy = createServer((client) => {
    if (mode === 'refusing') {
      client.destroy();
      return;
    }
    const database = connect(Number(target.port), target.hostname);
    for (const [from, to] of [
      [client, database],
      [database, client],
    ] as const) {
      sockets.add(from);
      from.on('data', (data) => {
        if (mode === 'open') to.write(data);
      });
      from.on('error', () => from.destroy());
      from.on('close', () => {
        sockets.delete(from);
        to.destroy();
      });
    }
  });
  proxy.listen(0, '127.0.0.1');
  await once(proxy, 'listening');

  const url = new URL(databaseUrl);
  url.port = (proxy.address() as AddressInfo).port.toString();

  const dropConnections = () => {
    for (const socket of sockets) socket.destroy();
  };
  return {
    url: url.href,
    setMode: (next: Mode) => {
      mode = next;
      if (next === 'refusing') dropConnections();
    },
    close: () => {
      dropConnections();
      proxy.close();
    },
  };
}
