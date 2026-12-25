import { trace } from '@opentelemetry/api';
import pg from 'pg';
import { pino } from 'pino';

export type { PoolClient } from 'pg';

export function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) throw new Error(`environment variable ${name} is not set`);
  return value;
}

export const log = pino({
  base: { service: process.env.OTEL_SERVICE_NAME ?? 'title' },
  timestamp: () => `,"time":"${Temporal.Now.instant().toString({ smallestUnit: 'millisecond' })}"`,
  formatters: { level: (label) => ({ level: label }) },
  mixin: () => {
    const span = trace.getActiveSpan()?.spanContext();
    return span ? { traceId: span.traceId } : {};
  },
});

export function connectionConfig(url = env('DATABASE_URL')): pg.PoolConfig {
  return { connectionString: url, ssl: process.env.PGSSL === 'require' ? { rejectUnauthorized: true } : false };
}

export class Database {
  readonly pool: pg.Pool;

  constructor(config: pg.PoolConfig = connectionConfig()) {
    this.pool = new pg.Pool({ max: 10, ...config });
    this.pool.on('error', (err) => log.error({ err: err.message }, 'idle database connection failed'));
  }

  /**
   * The only way to reach tenant data. The tenant is set for one transaction, so a pooled connection
   * never carries it over; without it the row level security policies return nothing.
   */
  async withTenant<T>(slug: string, work: (client: pg.PoolClient, tenantId: string) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_slug', $1, true)`, [slug]);
      const tenant = await client.query<{ id: string }>(
        `SELECT id, set_config('app.tenant_id', id::text, true) FROM tenants WHERE slug = $1`,
        [slug],
      );
      if (!tenant.rows[0]) throw new Error(`unknown tenant ${slug}`);
      const result = await work(client, tenant.rows[0].id);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
