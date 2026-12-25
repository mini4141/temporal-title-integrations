import type { AddressInfo } from 'node:net';
import { WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { buildApp } from '@title/api/src/app.ts';
import { EventFeed } from '@title/api/src/events.ts';
import { migrate } from '@title/db';
import { Database } from '@title/platform';
import { type Activities, createActivities } from '@title/worker/src/activities.ts';
import type { OrderInput } from '@title/worker/src/workflows/index.ts';
import type { FastifyInstance } from 'fastify';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let container: StartedPostgreSqlContainer;
let db: Database;
let feed: EventFeed;
let app: FastifyInstance;
let activities: Activities;
let privateKey: CryptoKey;
const started = new Map<string, OrderInput>();

beforeAll(async () => {
  container = await new PostgreSqlContainer('postgres:17-alpine')
    .withLabels({ project: 'temporal-title-integrations' })
    .start();
  await migrate(container.getConnectionUri(), 'app-password');
  const url = new URL(container.getConnectionUri());
  url.username = 'title_app';
  url.password = 'app-password';
  db = new Database({ connectionString: url.href });
  feed = new EventFeed({ connectionString: url.href });
  await feed.start();

  const pair = await generateKeyPair('RS256');
  privateKey = pair.privateKey;
  const keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), alg: 'RS256', kid: 'k' }] });
  // Stands in for Temporal's rule that a workflow id is used once.
  const temporal = {
    workflow: {
      start: async (_type: string, options: { workflowId: string; args: [OrderInput] }) => {
        if (started.has(options.workflowId))
          throw new WorkflowExecutionAlreadyStartedError('exists', options.workflowId, 'titleOrder');
        started.set(options.workflowId, options.args[0]);
      },
    },
  };
  app = await buildApp({
    db,
    feed,
    temporal: temporal as never,
    oidc: { issuer: 'test', audience: 'title-api', keys },
    portal: { authority: 'test', clientId: 'portal', scope: 'openid' },
  });
  await app.listen({ port: 0 });
  activities = createActivities(db, {
    providerUrls: { tax: 'http://localhost:1', records: 'http://localhost:1', court: 'http://localhost:1' },
    smtpUrl: '',
    webhookUrl: '',
  });
});
afterAll(async () => {
  app?.server.closeAllConnections();
  await app?.close();
  await feed?.close();
  await db?.close();
  await container?.stop();
});

const token = (role: string, audience = 'title-api') =>
  new SignJWT({ roles: [role], preferred_username: role })
    .setProtectedHeader({ alg: 'RS256', kid: 'k' })
    .setIssuer('test')
    .setAudience(audience)
    .setExpirationTime('5m')
    .sign(privateKey);
const call = async (role: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
  app.inject({ method, url, payload, headers: { authorization: `Bearer ${await token(role)}` } });
const newOrder = (number: string) => ({ number, parcel: '014-2201', address: '12 Mill Avenue', county: 'Essex' });

describe('row level security', () => {
  it('hides the orders of one tenant from another, in the API and in plain SQL', async () => {
    const created = await call('harbor.reviewer', 'POST', '/api/orders', newOrder('RLS-1'));
    expect(created.statusCode).toBe(201);

    const list = await call('cove.reviewer', 'GET', '/api/orders?q=RLS-1');
    expect(list.json()).toEqual([]);
    const query = { query: `{ order(id: "${created.json().id}") { number } }` };
    expect((await call('cove.reviewer', 'POST', '/api/graphql', query)).json().data.order).toBeNull();
    expect((await call('harbor.reviewer', 'POST', '/api/graphql', query)).json().data.order.number).toBe('RLS-1');

    const without = await db.pool.query('SELECT count(*)::int AS n FROM orders');
    expect(without.rows[0].n).toBe(0);
    await expect(
      db.withTenant('cove', (c) =>
        c.query(
          `INSERT INTO orders (tenant_id, number, parcel, address, county)
                 SELECT $1::uuid, 'X-1', 'p', 'a', 'c'`,
          [crypto.randomUUID()],
        ),
      ),
    ).rejects.toThrow('row-level security');
  });
});

describe('idempotency', () => {
  it('starts one workflow for a repeated request', async () => {
    const first = await call('harbor.reviewer', 'POST', '/api/orders', newOrder('IDEM-1'));
    const second = await call('harbor.reviewer', 'POST', '/api/orders', newOrder('IDEM-1'));
    expect([first.statusCode, second.statusCode]).toEqual([201, 200]);
    expect(second.json().id).toBe(first.json().id);
  });

  it('merges and releases once when activities run twice, and keeps payloads immutable', async () => {
    const { id } = (await call('harbor.reviewer', 'POST', '/api/orders', newOrder('IDEM-2'))).json();
    const order = started.get('order-harbor-IDEM-2') as OrderInput;
    for (let i = 0; i < 2; i++) {
      await activities.startGathering(order);
      await activities.mergeReport(order, { tax: null, records: null, court: { judgments: [] } });
      await activities.releaseReport(order, 'rio');
    }
    const counts = await db.withTenant('harbor', async (c) => {
      await c.query(
        `INSERT INTO provider_payloads (tenant_id, order_id, provider, raw) VALUES (current_tenant(), $1, 'tax', '{}')`,
        [id],
      );
      const { rows } = await c.query(
        `SELECT (SELECT count(*)::int FROM documents WHERE order_id = $1) AS documents,
                (SELECT count(*)::int FROM outbox WHERE order_id = $1) AS outbox`,
        [id],
      );
      return rows[0];
    });
    expect(counts).toEqual({ documents: 1, outbox: 2 });
    const admin = new Database({ connectionString: container.getConnectionUri() });
    await expect(admin.pool.query(`UPDATE provider_payloads SET raw = '[]'`)).rejects.toThrow('insert-only');
    await admin.close();
  });
});

describe('API', () => {
  it('refuses missing, foreign and under-privileged tokens', async () => {
    expect((await app.inject('/api/orders')).statusCode).toBe(401);
    const foreign = await app.inject({
      url: '/api/orders',
      headers: { authorization: `Bearer ${await token('harbor.admin', 'other-api')}` },
    });
    expect(foreign.statusCode).toBe(401);
    expect((await call('harbor.reviewer', 'GET', '/api/admin/summary')).statusCode).toBe(403);
    expect((await call('harbor.admin', 'GET', '/api/admin/summary')).statusCode).toBe(200);
  });

  it('saves an edited version, refuses a stale one and finds it with GraphQL', async () => {
    const { id } = (await call('harbor.reviewer', 'POST', '/api/orders', newOrder('EDIT-1'))).json();
    const order = started.get('order-harbor-EDIT-1') as OrderInput;
    await activities.startGathering(order);
    await activities.mergeReport(order, { tax: null, records: null, court: null });
    const body = {
      property: { parcel: '014-2201', address: '12 Mill Avenue', county: 'Kent' },
      taxes: { year: 2026, amountDueCents: 100, status: 'delinquent' },
      deeds: [],
      liens: [],
      judgments: [],
      missing: [],
      notes: '',
    };
    const save = (baseVersion: number, value: object) =>
      call('harbor.reviewer', 'PUT', `/api/orders/${id}/document`, { baseVersion, body: value });
    expect((await save(1, body)).json()).toEqual({ version: 2 });
    expect((await save(1, body)).statusCode).toBe(409);
    expect((await save(2, { ...body, taxes: { year: 'x' } })).statusCode).toBe(422);

    const search = {
      query: `{ searchDocuments(filter: { taxStatus: "delinquent", county: "Kent" }) { number version } }`,
    };
    const found = await call('harbor.reviewer', 'POST', '/api/graphql', search);
    expect(found.json().data.searchDocuments).toEqual([{ number: 'EDIT-1', version: 2 }]);
    const foreign = await call('cove.reviewer', 'POST', '/api/graphql', search);
    expect(foreign.json().data.searchDocuments).toEqual([]);
  });

  it('streams events of the own tenant only', async () => {
    const { port } = app.server.address() as AddressInfo;
    const abort = new AbortController();
    const response = await fetch(`http://localhost:${port}/api/events`, {
      headers: { authorization: `Bearer ${await token('cove.reviewer')}` },
      signal: abort.signal,
    });
    const reader = (response.body as ReadableStream<Uint8Array<ArrayBuffer>>)
      .pipeThrough(new TextDecoderStream())
      .getReader();
    await reader.read(); // the retry line: the subscription is active
    for (const tenant of ['harbor', 'cove']) {
      const number = `SSE-${tenant}`;
      await call(`${tenant}.reviewer`, 'POST', '/api/orders', newOrder(number));
      await activities.startGathering(started.get(`order-${tenant}-${number}`) as OrderInput);
    }
    const { value } = await reader.read();
    abort.abort();
    expect(value).toContain('order.gathering');
    expect(value).toContain((started.get('order-cove-SSE-cove') as OrderInput).orderId);
  });
});
