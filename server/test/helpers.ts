import { pool, migrate } from '../src/db.js';

export async function resetDb(): Promise<void> {
  await migrate();
  await pool.query(`TRUNCATE staff, sessions, entities, payments, shifts, activity_log, applied_changesets RESTART IDENTITY CASCADE`);
  await pool.query(`ALTER SEQUENCE ticket_seq RESTART WITH 1`);
}
