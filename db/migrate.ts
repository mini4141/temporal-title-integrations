// Applies the migrations, sets the password of the restricted role and seeds the two tenants. Safe to re-run.
import { readdir, readFile } from 'node:fs/promises';
import { connectionConfig, env, log } from '@title/platform';
import pg from 'pg';

export async function migrate(adminUrl: string, appPassword: string): Promise<void> {
  const client = new pg.Client(connectionConfig(adminUrl));
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(7233)');
    const role = await client.query(`SELECT 1 FROM pg_roles WHERE rolname = 'title_app'`);
    if (!role.rowCount) await client.query('CREATE ROLE title_app LOGIN');
    await client.query(`ALTER ROLE title_app PASSWORD ${client.escapeLiteral(appPassword)}`);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
    const dir = new URL('./migrations/', import.meta.url);
    for (const name of (await readdir(dir)).sort()) {
      const done = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [name]);
      if (done.rowCount) continue;
      await client.query('BEGIN');
      await client.query(await readFile(new URL(name, dir), 'utf8'));
      await client.query('INSERT INTO schema_migrations VALUES ($1)', [name]);
      await client.query('COMMIT');
      log.info({ name }, 'migration applied');
    }
    await client.query(await readFile(new URL('./seed.sql', import.meta.url), 'utf8'));
    log.info('database ready');
  } finally {
    await client.end();
  }
}

if (import.meta.main) await migrate(env('ADMIN_DATABASE_URL'), env('APP_DB_PASSWORD'));
