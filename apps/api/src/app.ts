import swagger from '@fastify/swagger';
import type { Client } from '@temporalio/client';
import { type Database, log } from '@title/platform';
import type { Report } from '@title/schemas';
import Fastify, { type FastifyInstance } from 'fastify';
import { authenticate, type OidcConfig, requireAdmin } from './auth.ts';
import type { EventFeed } from './events.ts';
import { graphql } from './graphql.ts';
import { type NewOrder, Orders } from './orders.ts';

export interface Deps {
  db: Database;
  temporal: Pick<Client, 'workflow'>;
  feed: EventFeed;
  oidc: OidcConfig;
  /** What the browser needs to start the sign-in. */
  portal: { authority: string; clientId: string; scope: string };
}
interface Theme {
  primary: string;
  accent: string;
  mark: string;
}

const text = (maxLength: number) => ({ type: 'string', minLength: 1, maxLength }) as const;
const colour = { type: 'string', pattern: '^#[0-9a-f]{6}$' } as const;
const byId = { type: 'object', properties: { id: { type: 'string', format: 'uuid' } }, required: ['id'] } as const;

export async function buildApp({ db, temporal, feed, oidc, portal }: Deps): Promise<FastifyInstance> {
  const app = Fastify({ loggerInstance: log, bodyLimit: 256 * 1024 }) as unknown as FastifyInstance;
  const orders = new Orders(db, temporal);

  await app.register(swagger, {
    openapi: {
      info: { title: 'Title orders', version: '1.0.0' },
      components: { securitySchemes: { oidc: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      security: [{ oidc: [] }],
    },
  });
  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, 'request failed');
    reply.code(status).send({ error: status >= 500 ? 'internal error' : err.message });
  });

  app.get('/healthz', { schema: { hide: true }, logLevel: 'warn' }, async () => {
    await db.pool.query('SELECT 1');
    return { status: 'ok' };
  });
  app.get('/api/config', { schema: { security: [] } }, () => portal);
  app.get('/api/openapi.json', { schema: { hide: true } }, () => app.swagger());

  await app.register(async (secured) => {
    secured.addHook('onRequest', async (req) => {
      req.principal = await authenticate(req, oidc);
    });
    await graphql(secured, { orders });

    secured.get('/api/me', async (req) => {
      const { tenant, role, name } = req.principal;
      const row = await db.withTenant(tenant, async (c) => (await c.query('SELECT name, theme FROM tenants')).rows[0]);
      return { user: name, role, tenant: { slug: tenant, ...row } };
    });

    secured.get<{ Querystring: { state?: string; q?: string } }>(
      '/api/orders',
      {
        schema: {
          querystring: {
            type: 'object',
            properties: {
              state: { type: 'string', enum: ['new', 'gathering', 'review', 'released'] },
              q: { type: 'string', maxLength: 100 },
            },
          },
        },
      },
      (req) => orders.list(req.principal, req.query),
    );

    secured.post<{ Body: NewOrder }>(
      '/api/orders',
      {
        schema: {
          description: 'Starts the order workflow. Repeating the request returns the first order.',
          body: {
            type: 'object',
            additionalProperties: false,
            required: ['number', 'parcel', 'address', 'county'],
            properties: {
              number: { type: 'string', pattern: '^[A-Za-z0-9-]{3,30}$' },
              parcel: text(30),
              address: text(120),
              county: text(40),
            },
          },
        },
      },
      async (req, reply) => {
        const { order, created } = await orders.create(req.principal, req.body);
        return reply.code(created ? 201 : 200).send(order);
      },
    );

    secured.put<{ Params: { id: string }; Body: { baseVersion: number; body: Report } }>(
      '/api/orders/:id/document',
      {
        schema: {
          params: byId,
          body: {
            type: 'object',
            required: ['baseVersion', 'body'],
            properties: { baseVersion: { type: 'integer' }, body: { type: 'object', additionalProperties: true } },
          },
        },
      },
      (req) => orders.saveDocument(req.principal, req.params.id, req.body.baseVersion, req.body.body),
    );

    secured.post<{ Params: { id: string } }>(
      '/api/orders/:id/release',
      { schema: { params: byId } },
      async (req, reply) => reply.code(202).send(await orders.release(req.principal, req.params.id)),
    );

    secured.get('/api/events', { schema: { description: 'Server-Sent Events of the tenant.' } }, async (req, reply) => {
      const tenantId = await db.withTenant(req.principal.tenant, async (_c, id) => id);
      reply.hijack();
      const stream = reply.raw;
      stream.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
      });
      stream.write('retry: 2000\n\n');
      const stop = feed.subscribe(tenantId, ({ tenantId: _, ...event }) => {
        stream.write(`id: ${event.id}\nevent: order\ndata: ${JSON.stringify(event)}\n\n`);
      });
      const heartbeat = setInterval(() => stream.write(': ping\n\n'), 15_000);
      // The stream ends with the token. The browser reconnects with its renewed one.
      const expiry = setTimeout(() => stream.end(), Math.max(0, req.principal.expiresAt - Date.now()));
      stream.on('close', () => {
        stop();
        clearInterval(heartbeat);
        clearTimeout(expiry);
      });
    });

    secured.put<{ Body: { name: string; theme: Theme } }>(
      '/api/admin/tenant',
      {
        preHandler: requireAdmin,
        schema: {
          body: {
            type: 'object',
            additionalProperties: false,
            required: ['name', 'theme'],
            properties: {
              name: text(60),
              theme: {
                type: 'object',
                additionalProperties: false,
                required: ['primary', 'accent', 'mark'],
                properties: { primary: colour, accent: colour, mark: text(2) },
              },
            },
          },
        },
      },
      (req) =>
        db.withTenant(req.principal.tenant, async (c) => {
          const { rows } = await c.query('UPDATE tenants SET name = $1, theme = $2 RETURNING slug, name, theme', [
            req.body.name,
            req.body.theme,
          ]);
          return rows[0];
        }),
    );

    secured.get('/api/admin/summary', { preHandler: requireAdmin }, (req) =>
      db.withTenant(req.principal.tenant, async (c) => {
        const states = await c.query('SELECT state, count(*)::int AS count FROM orders GROUP BY state ORDER BY state');
        const providers = await c.query(
          `SELECT provider, count(*)::int AS requests, sum(attempts)::int AS attempts,
                  count(*) FILTER (WHERE state = 'rejected')::int AS rejected
           FROM provider_requests GROUP BY provider ORDER BY provider`,
        );
        return { states: states.rows, providers: providers.rows };
      }),
    );
  });
  return app;
}
