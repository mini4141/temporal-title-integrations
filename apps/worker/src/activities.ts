import { ApplicationFailure } from '@temporalio/common';
import {
  type Channel,
  fetchRaw,
  type Notification,
  normalize,
  type RawPayload,
  routeRelease,
  type SinkConfig,
  send,
} from '@title/adapters';
import { type Database, log, type PoolClient } from '@title/platform';
import { assertValid, MalformedPayload, type Normalized, PROVIDERS, type Provider, type Report } from '@title/schemas';
import type { OrderInput } from './workflows/index.ts';

export interface ActivityConfig extends SinkConfig {
  providerUrls: Record<Provider, string>;
}
export type Activities = ReturnType<typeof createActivities>;

/** Every activity can run more than once, so every write is an upsert, a conditional update or ignored on conflict. */
export function createActivities(db: Database, config: ActivityConfig) {
  const event = (client: PoolClient, orderId: string, type: string, data: object = {}) =>
    client.query(`INSERT INTO order_events (tenant_id, order_id, type, data) VALUES (current_tenant(), $1, $2, $3)`, [
      orderId,
      type,
      data,
    ]);

  const providerState = (order: OrderInput, provider: Provider, state: string, error: string | null = null) =>
    db.withTenant(order.tenant, async (client) => {
      const { rows } = await client.query<{ attempts: number }>(
        `UPDATE provider_requests SET state = $3, error = $4, updated_at = now()
         WHERE order_id = $1 AND provider = $2 RETURNING attempts`,
        [order.orderId, provider, state, error],
      );
      await event(client, order.orderId, `provider.${state}`, { provider, attempts: rows[0]?.attempts, error });
    });

  return {
    async startGathering(order: OrderInput): Promise<void> {
      await db.withTenant(order.tenant, async (client) => {
        const changed = await client.query(
          `UPDATE orders SET state = 'gathering', updated_at = now() WHERE id = $1 AND state = 'new'`,
          [order.orderId],
        );
        if (changed.rowCount) await event(client, order.orderId, 'order.gathering');
      });
    },

    async askProvider(order: OrderInput, provider: Provider): Promise<Normalized[Provider]> {
      const correlationId = `${order.tenant}-${order.number}-${provider}`;
      const cached = await db.withTenant(order.tenant, async (client) => {
        const { rows } = await client.query<{ attempts: number }>(
          `INSERT INTO provider_requests (order_id, provider, tenant_id, correlation_id, state)
           VALUES ($1, $2, current_tenant(), $3, 'running')
           ON CONFLICT (order_id, provider)
             DO UPDATE SET state = 'running', attempts = provider_requests.attempts + 1, updated_at = now()
           RETURNING attempts`,
          [order.orderId, provider, correlationId],
        );
        await event(client, order.orderId, 'provider.running', { provider, attempts: rows[0]?.attempts });
        return readPayload(client, order.orderId, provider);
      });
      try {
        const raw =
          cached ??
          (await store(
            order,
            provider,
            await fetchRaw(provider, config.providerUrls[provider], { parcel: order.parcel, correlationId }),
          ));
        const value = normalize(provider, raw);
        await providerState(order, provider, 'done');
        return value;
      } catch (err) {
        const message = reason(err);
        const malformed = err instanceof MalformedPayload;
        await providerState(order, provider, malformed ? 'rejected' : 'retrying', message);
        log.warn({ order: order.number, provider, malformed, message }, 'provider call failed');
        if (malformed) throw ApplicationFailure.nonRetryable(message, 'MalformedPayload');
        throw ApplicationFailure.retryable(message, 'ProviderUnavailable');
      }
    },

    async mergeReport(order: OrderInput, parts: { [P in Provider]: Normalized[P] | null }): Promise<Provider[]> {
      const missing = PROVIDERS.filter((p) => parts[p] === null);
      await db.withTenant(order.tenant, async (client) => {
        const { rows } = await client.query<Report['property']>(
          'SELECT parcel, address, county FROM orders WHERE id = $1',
          [order.orderId],
        );
        const body: Report = {
          property: rows[0] as Report['property'],
          taxes: parts.tax,
          deeds: parts.records?.deeds ?? [],
          liens: parts.records?.liens ?? [],
          judgments: parts.court?.judgments ?? [],
          missing,
          notes: '',
        };
        assertValid('report', body);
        await client.query(
          `INSERT INTO documents (order_id, version, tenant_id, body, edited_by)
           VALUES ($1, 1, current_tenant(), $2, 'workflow') ON CONFLICT DO NOTHING`,
          [order.orderId, body],
        );
        const changed = await client.query(
          `UPDATE orders SET state = 'review', updated_at = now() WHERE id = $1 AND state = 'gathering'`,
          [order.orderId],
        );
        if (changed.rowCount) await event(client, order.orderId, 'order.review', { missing });
      });
      return missing;
    },

    async escalate(order: OrderInput, deadline: string): Promise<void> {
      await db.withTenant(order.tenant, async (client) => {
        const changed = await client.query(
          `UPDATE orders SET escalated_at = now(), updated_at = now() WHERE id = $1 AND escalated_at IS NULL`,
          [order.orderId],
        );
        if (changed.rowCount) await event(client, order.orderId, 'order.escalated', { deadline });
      });
    },

    /** Release and outbox rows are one transaction: a released order always has its notifications waiting. */
    async releaseReport(order: OrderInput, by: string): Promise<Channel[]> {
      const channels = routeRelease();
      await db.withTenant(order.tenant, async (client) => {
        const changed = await client.query(
          `UPDATE orders SET state = 'released', released_by = $2, updated_at = now() WHERE id = $1 AND state = 'review'`,
          [order.orderId, by],
        );
        if (!changed.rowCount) return;
        for (const channel of channels) {
          const payload: Notification = {
            key: `${order.orderId}-${channel}`,
            tenant: order.tenant,
            orderNumber: order.number,
            releasedBy: by,
          };
          await client.query(
            `INSERT INTO outbox (tenant_id, order_id, channel, payload) VALUES (current_tenant(), $1, $2, $3)
             ON CONFLICT DO NOTHING`,
            [order.orderId, channel, payload],
          );
        }
        await event(client, order.orderId, 'order.released', { by });
      });
      return channels;
    },

    /** The row lock keeps two attempts from sending at the same time. */
    async deliver(order: OrderInput, channel: Channel): Promise<void> {
      await db.withTenant(order.tenant, async (client) => {
        const { rows } = await client.query<{ id: string; payload: Notification }>(
          `SELECT id, payload FROM outbox WHERE order_id = $1 AND channel = $2 AND sent_at IS NULL FOR UPDATE`,
          [order.orderId, channel],
        );
        if (!rows[0]) return;
        await send(channel, rows[0].payload, config);
        await client.query('UPDATE outbox SET sent_at = now() WHERE id = $1', [rows[0].id]);
        await event(client, order.orderId, 'notification.sent', { channel });
      });
      log.info({ order: order.number, channel }, 'notification sent');
    },
  };

  /** First answer wins. A repeated attempt reads the stored one, so every step sees the same payload. */
  function store(order: OrderInput, provider: Provider, raw: RawPayload): Promise<RawPayload> {
    return db.withTenant(order.tenant, async (client) => {
      await client.query(
        `INSERT INTO provider_payloads (tenant_id, order_id, provider, raw) VALUES (current_tenant(), $1, $2, $3)
         ON CONFLICT (order_id, provider) DO NOTHING`,
        [order.orderId, provider, raw],
      );
      return (await readPayload(client, order.orderId, provider)) as RawPayload;
    });
  }
}

async function readPayload(client: PoolClient, orderId: string, provider: Provider): Promise<RawPayload | undefined> {
  const { rows } = await client.query<{ raw: RawPayload }>(
    'SELECT raw FROM provider_payloads WHERE order_id = $1 AND provider = $2',
    [orderId, provider],
  );
  return rows[0]?.raw;
}

function reason(err: unknown): string {
  const { message, cause } = err as Error;
  const detail = (cause as { code?: string })?.code;
  return (detail ? `${message} (${detail})` : message).slice(0, 500);
}
