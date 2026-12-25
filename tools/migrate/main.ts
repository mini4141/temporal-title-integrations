// One-time move of closed orders from the legacy MySQL store to PostgreSQL. Safe to re-run: existing orders are kept.
import { readFile } from 'node:fs/promises';
import { Database, env, log } from '@title/platform';
import { assertValid, type Report } from '@title/schemas';
import mysql from 'mysql2/promise';

interface LegacyOrder extends mysql.RowDataPacket {
  order_no: string;
  parcel_no: string;
  prop_addr: string;
  county_nm: string;
  tax_status: 'P' | 'D' | 'X';
  tax_amount: string;
  closed_on: string;
}
const BRANCHES = { HBR: 'harbor', CVE: 'cove' };
const TAX_STATUS = { P: 'paid', D: 'due', X: 'delinquent' } as const;

const legacy = await mysql.createConnection({ uri: env('LEGACY_URL'), dateStrings: true, multipleStatements: true });
await legacy.query(await readFile(new URL('./legacy.sql', import.meta.url), 'utf8'));
const db = new Database();
let mismatch = false;

for (const [branch, tenant] of Object.entries(BRANCHES)) {
  const [rows] = await legacy.query<LegacyOrder[]>(
    'SELECT * FROM title_orders WHERE branch_code = ? ORDER BY order_no',
    [branch],
  );
  const { inserted, stored } = await db.withTenant(tenant, async (client, tenantId) => {
    let inserted = 0;
    for (const row of rows) {
      // The legacy server stored local time without a zone.
      const closed = Temporal.PlainDateTime.from(row.closed_on.replace(' ', 'T')).toZonedDateTime('America/New_York');
      const body: Report = {
        property: { parcel: row.parcel_no, address: row.prop_addr, county: row.county_nm },
        taxes: {
          year: closed.year,
          amountDueCents: Math.round(Number(row.tax_amount) * 100),
          status: TAX_STATUS[row.tax_status],
        },
        deeds: [],
        liens: [],
        judgments: [],
        missing: ['records', 'court'],
        notes: 'Moved from the legacy store.',
      };
      assertValid('report', body);
      const order = await client.query<{ id: string }>(
        `INSERT INTO orders (tenant_id, number, parcel, address, county, state, source, released_by, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'released', 'legacy', 'legacy', $6, $6)
         ON CONFLICT (tenant_id, number) DO NOTHING RETURNING id`,
        [tenantId, row.order_no, row.parcel_no, row.prop_addr, row.county_nm, closed.toInstant().toString()],
      );
      if (!order.rows[0]) continue;
      inserted++;
      await client.query(
        `INSERT INTO documents (order_id, version, tenant_id, body, edited_by) VALUES ($1, 1, $2, $3, 'legacy')`,
        [order.rows[0].id, tenantId, body],
      );
    }
    const count = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM orders WHERE source = 'legacy'`);
    return { inserted, stored: count.rows[0]?.n };
  });
  const match = stored === rows.length;
  mismatch ||= !match;
  log.info({ tenant, mysql: rows.length, postgres: stored, inserted, match }, 'legacy orders moved');
}
await legacy.end();
await db.close();
if (mismatch) {
  log.error('row counts differ');
  process.exit(1);
}
