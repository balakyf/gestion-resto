import { describe, it, expect, afterAll } from 'vitest';
import { pool, migrate } from '../src/db.js';

describe('database', () => {
  afterAll(async () => { await pool.end(); });

  it('migrates twice without error and creates the tables', async () => {
    await migrate();
    await migrate();
    const r = await pool.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`);
    const names = r.rows.map(x => x.table_name);
    for (const t of ['staff', 'sessions', 'entities', 'payments', 'shifts', 'activity_log', 'applied_changesets', 'schema_migrations']) expect(names).toContain(t);
  });
});
