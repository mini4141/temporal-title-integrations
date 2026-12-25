import { type Client, WorkflowExecutionAlreadyStartedError } from '@temporalio/client';
import type { Database, PoolClient } from '@title/platform';
import { assertValid, MalformedPayload, type Report } from '@title/schemas';
import { HttpError, type Principal } from './auth.ts';

export interface NewOrder {
  number: string;
  parcel: string;
  address: string;
  county: string;
}
export interface OrderRow extends NewOrder {
  id: string;
  state: 'new' | 'gathering' | 'review' | 'released';
  source: string;
  workflowId: string | null;
  releasedBy: string | null;
  escalatedAt: string | null;
  createdAt: string;
  updatedAt: string;
  version: number | null;
  providers: { provider: string; state: string; attempts: number; error: string | null }[];
}

const ORDER = `
  SELECT o.id, o.number, o.parcel, o.address, o.county, o.state, o.source, o.workflow_id AS "workflowId",
         o.released_by AS "releasedBy", o.escalated_at AS "escalatedAt", o.created_at AS "createdAt",
         o.updated_at AS "updatedAt",
         (SELECT max(version) FROM documents d WHERE d.order_id = o.id) AS version,
         coalesce((SELECT jsonb_agg(jsonb_build_object('provider', p.provider, 'state', p.state,
                     'attempts', p.attempts, 'error', p.error) ORDER BY p.provider)
                   FROM provider_requests p WHERE p.order_id = o.id), '[]') AS providers
  FROM orders o`;

export class Orders {
  readonly #db: Database;
  readonly #temporal: Pick<Client, 'workflow'>;

  constructor(db: Database, temporal: Pick<Client, 'workflow'>) {
    this.#db = db;
    this.#temporal = temporal;
  }

  list(who: Principal, filter: { state?: string; q?: string }): Promise<OrderRow[]> {
    return this.#db.withTenant(who.tenant, async (client) => {
      const { rows } = await client.query<OrderRow>(
        `${ORDER} WHERE ($1::text IS NULL OR o.state = $1)
           AND ($2::text IS NULL OR concat_ws(' ', o.number, o.parcel, o.address, o.county) ILIKE '%' || $2 || '%')
         ORDER BY o.created_at DESC LIMIT 200`,
        [filter.state ?? null, filter.q || null],
      );
      return rows;
    });
  }

  /**
   * The workflow id is built from tenant and order number, and Temporal refuses a second run of it. A repeated
   * request therefore returns the first order, and also repairs an order whose workflow was never started.
   */
  async create(who: Principal, input: NewOrder): Promise<{ order: OrderRow; created: boolean }> {
    const workflowId = `order-${who.tenant}-${input.number}`;
    const { order, timeZone } = await this.#db.withTenant(who.tenant, async (client) => {
      await client.query(
        `INSERT INTO orders (tenant_id, number, parcel, address, county, workflow_id)
         VALUES (current_tenant(), $1, $2, $3, $4, $5) ON CONFLICT (tenant_id, number) DO NOTHING`,
        [input.number, input.parcel, input.address, input.county, workflowId],
      );
      const { rows } = await client.query<OrderRow>(`${ORDER} WHERE o.number = $1`, [input.number]);
      const tenant = await client.query<{ timezone: string }>('SELECT timezone FROM tenants');
      return { order: rows[0] as OrderRow, timeZone: tenant.rows[0]?.timezone as string };
    });
    if (order.source === 'legacy') throw new HttpError(409, 'number belongs to a migrated order');
    try {
      await this.#temporal.workflow.start('titleOrder', {
        taskQueue: 'title-orders',
        workflowId,
        workflowIdReusePolicy: 'REJECT_DUPLICATE',
        args: [{ tenant: who.tenant, timeZone, orderId: order.id, number: order.number, parcel: order.parcel }],
      });
      return { order, created: true };
    } catch (err) {
      if (err instanceof WorkflowExecutionAlreadyStartedError) return { order, created: false };
      throw err;
    }
  }

  saveDocument(who: Principal, orderId: string, baseVersion: number, body: Report): Promise<{ version: number }> {
    try {
      assertValid('report', body);
    } catch (err) {
      if (err instanceof MalformedPayload) throw new HttpError(422, err.message);
      throw err;
    }
    return this.#db.withTenant(who.tenant, async (client) => {
      const order = await find(client, orderId, 'FOR UPDATE OF o');
      if (order.state !== 'review') throw new HttpError(409, `order is ${order.state}`);
      if (order.version !== baseVersion) throw new HttpError(409, `version ${order.version} is newer than yours`);
      const version = baseVersion + 1;
      await client.query(
        `INSERT INTO documents (order_id, version, tenant_id, body, edited_by) VALUES ($1, $2, current_tenant(), $3, $4)`,
        [orderId, version, body, who.name],
      );
      await client.query(
        `INSERT INTO order_events (tenant_id, order_id, type, data) VALUES (current_tenant(), $1, 'document.saved', $2)`,
        [orderId, { version, by: who.name }],
      );
      return { version };
    });
  }

  async release(who: Principal, orderId: string): Promise<{ state: string }> {
    const order = await this.#db.withTenant(who.tenant, (client) => find(client, orderId));
    if (order.state === 'released') return { state: 'released' };
    if (order.state !== 'review') throw new HttpError(409, `order is ${order.state}`);
    await this.#temporal.workflow.getHandle(order.workflowId as string).signal('release', { by: who.name });
    return { state: 'releasing' };
  }

  detail(who: Principal, orderId: string) {
    return this.#db.withTenant(who.tenant, async (client) => {
      const order = await find(client, orderId);
      const all = async <T extends object>(sql: string) => (await client.query<T>(sql, [orderId])).rows;
      const [document] = await all<{ version: number; body: Report; editedBy: string }>(
        `SELECT version, body, edited_by AS "editedBy" FROM documents WHERE order_id = $1 ORDER BY version DESC LIMIT 1`,
      );
      return {
        ...order,
        document: document ?? null,
        payloads: await all(
          `SELECT provider, raw->>'protocol' AS protocol, raw->>'body' AS body, received_at AS "receivedAt"
           FROM provider_payloads WHERE order_id = $1 ORDER BY received_at`,
        ),
        notifications: await all(
          `SELECT channel, sent_at AS "sentAt" FROM outbox WHERE order_id = $1 ORDER BY channel`,
        ),
        events: await all(`SELECT id, type, data, at FROM order_events WHERE order_id = $1 ORDER BY id`),
      };
    });
  }

  search(who: Principal, filter: object) {
    return this.#db.withTenant(who.tenant, async (client) => {
      const { rows } = await client.query(
        `SELECT s.order_id AS "orderId", o.number, s.version, s.body
         FROM search_documents($1) s JOIN orders o ON o.id = s.order_id`,
        [filter],
      );
      return rows;
    });
  }
}

async function find(client: PoolClient, orderId: string, lock = ''): Promise<OrderRow> {
  const { rows } = await client.query<OrderRow>(`${ORDER} WHERE o.id = $1 ${lock}`, [orderId]);
  if (!rows[0]) throw new HttpError(404, 'order not found');
  return rows[0];
}
