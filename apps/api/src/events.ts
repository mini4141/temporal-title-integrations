import { EventEmitter } from 'node:events';
import { connectionConfig, log } from '@title/platform';
import pg from 'pg';

export interface OrderEvent {
  id: number;
  tenantId: string;
  orderId: string;
  type: string;
  data: Record<string, unknown>;
  at: string;
}

/** Listens on one PostgreSQL connection and hands each event to the open streams of its tenant. */
export class EventFeed {
  readonly #bus = new EventEmitter().setMaxListeners(0);
  readonly #config: pg.PoolConfig;
  #client: pg.Client | undefined;
  #closed = false;

  constructor(config: pg.PoolConfig = connectionConfig()) {
    this.#config = config;
  }

  async start(): Promise<void> {
    const client = new pg.Client(this.#config);
    client.on('notification', ({ payload }) => {
      const event: OrderEvent = JSON.parse(payload ?? '{}');
      this.#bus.emit(event.tenantId, event);
    });
    client.on('error', (err) => log.error({ err: err.message }, 'event feed connection failed'));
    client.on('end', () => {
      if (!this.#closed) setTimeout(() => this.start().catch(() => undefined), 1000);
    });
    await client.connect();
    await client.query('LISTEN order_events');
    this.#client = client;
  }

  subscribe(tenantId: string, listener: (event: OrderEvent) => void): () => void {
    this.#bus.on(tenantId, listener);
    return () => this.#bus.off(tenantId, listener);
  }

  async close(): Promise<void> {
    this.#closed = true;
    await this.#client?.end();
  }
}
