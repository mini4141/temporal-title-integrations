import { connect, createServer } from 'node:net';

/**
 * Locally the browser runs in a container on the compose network, but the sign-in needs the same
 * http://localhost addresses a person uses. These forwarders provide them.
 */
const targets: Record<number, [string, number]> = {
  8088: ['portal', 8080],
  8089: ['keycloak', 8080],
  8233: ['temporal', 8233],
  16686: ['jaeger', 16686],
};

export default async function forward() {
  const servers = Object.entries(targets).map(([port, [host, targetPort]]) =>
    createServer((client) => {
      const upstream = connect(targetPort, host);
      client.pipe(upstream).pipe(client);
      client.on('error', () => upstream.destroy());
      upstream.on('error', () => client.destroy());
    }).listen(Number(port), 'localhost'),
  );
  return () => {
    for (const server of servers) server.close();
  };
}
