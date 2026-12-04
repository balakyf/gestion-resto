import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const url = process.env.DATABASE_URL || 'postgres://postgres@127.0.0.1:5433/av_dev';
export const pool = new pg.Pool({ connectionString: url, max: 10 });
// an idle connection that breaks (database restart, network) is dropped by pg; without a listener it would stop the server
pool.on('error', err => { console.error('PostgreSQL idle connection error:', err.message); });

export type Client = pg.PoolClient;

export async function tx<T>(fn: (c: Client) => Promise<T>): Promise<T> {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

function migrationsDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // works from src/ (tsx) and dist/src/ (compiled)
  return here.includes(`${path.sep}dist${path.sep}`) ? path.resolve(here, '../../migrations') : path.resolve(here, '../migrations');
}

export async function migrate(): Promise<void> {
  await tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(424242)');
    await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await c.query('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    const dir = migrationsDir();
    for (const f of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
      if (done.has(f)) continue;
      await c.query(await readFile(path.join(dir, f), 'utf8'));
      await c.query('INSERT INTO schema_migrations(name) VALUES ($1)', [f]);
    }
  });
}
