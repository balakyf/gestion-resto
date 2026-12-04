import type { Client } from './db.js';

/** the open till; `lock` holds it until the transaction ends, so a till close waits for (or is waited on by) a payment */
export async function currentShiftId(c: Pick<Client, 'query'>, lock = false): Promise<number | null> {
  const r = await c.query(`SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1${lock ? ' FOR SHARE' : ''}`);
  return r.rows[0]?.id ?? null;
}

