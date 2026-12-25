import { Client, Connection } from '@temporalio/client';
import { OpenTelemetryWorkflowClientInterceptor } from '@temporalio/interceptors-opentelemetry';
import { Database, env } from '@title/platform';
import { buildApp } from './app.ts';
import { remoteKeys } from './auth.ts';
import { EventFeed } from './events.ts';

const db = new Database();
const feed = new EventFeed();
await feed.start();
const temporal = new Client({
  connection: Connection.lazy({ address: env('TEMPORAL_ADDRESS') }),
  interceptors: { workflow: [new OpenTelemetryWorkflowClientInterceptor()] },
});
const issuer = env('OIDC_ISSUER');
const app = await buildApp({
  db,
  temporal,
  feed,
  oidc: { issuer, audience: env('OIDC_AUDIENCE'), keys: remoteKeys(env('OIDC_JWKS_URL')) },
  portal: { authority: issuer, clientId: env('OIDC_PORTAL_CLIENT_ID'), scope: env('OIDC_SCOPE') },
});
await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8080) });

process.on('SIGTERM', async () => {
  app.server.closeAllConnections(); // event streams would hold the shutdown open
  await app.close();
  await feed.close();
  await db.close();
  process.exit(0);
});
