import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('activity journal', () => {
  let app: FastifyInstance, manager: string, cashier: string;
  const get = (cookie: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie } });
  const ev = (at: string, who: string, kind: string, text: string, tid: string | null = null) =>
    pool.query('INSERT INTO activity_log(at, who, kind, text, tid) VALUES ($1,$2,$3,$4,$5)', [at + 'Z', who, kind, text, tid]);

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('akossiwa', ['caisse']);
    manager = await login(app, 'selom'); cashier = await login(app, 'akossiwa');
    await ev('2026-12-02T19:00:00', 'Kossi A.', 'send', 'Commande envoyée · Table E4', 'E4');
    await ev('2026-12-02T21:00:00', 'Akossiwa T.', 'pay', 'Encaissé · Table E4 · 12 500 F', 'E4');
    await ev('2026-12-03T01:00:00', 'Sélom A.', 'mgr', 'Table E4 déplacée vers T2', 'T2'); // still the night of the 2nd
    await ev('2026-12-03T10:00:00', 'Kodjo A.', 'stock', 'Réception · 2 casiers Pils');
    await ev('2026-12-03T11:00:00', 'Sélom A.', 'weird', 'Quelque chose');
  });
  afterAll(async () => { await pool.end(); });

  it('lists a business day newest first, with the people who acted', async () => {
    const r = (await get(manager, '/api/journal?from=2026-12-02&to=2026-12-02')).json();
    expect(r.events.map((e: any) => e.kind)).toEqual(['mgr', 'pay', 'send']);
    expect(r.people).toEqual(['Akossiwa T.', 'Kossi A.', 'Sélom A.']);
    expect(r.more).toBe(false);
  });

  it('filters by family, person and text, and pages with « before »', async () => {
    const q = async (s: string) => (await get(manager, '/api/journal?from=2026-12-02&to=2026-12-03' + s)).json().events.map((e: any) => e.kind);
    expect(await q('&group=caisse')).toEqual(['pay']);
    expect(await q('&group=autres')).toEqual(['weird']);
    expect(await q('&who=' + encodeURIComponent('Sélom A.'))).toEqual(['weird', 'mgr']);
    expect(await q('&q=e4')).toEqual(['mgr', 'pay', 'send']);
    expect(await q('&q=100%25')).toEqual([]);
    const p1 = (await get(manager, '/api/journal?from=2026-12-02&to=2026-12-03&limit=2')).json();
    expect(p1.events).toHaveLength(2);
    expect(p1.more).toBe(true);
    const p2 = (await get(manager, '/api/journal?from=2026-12-02&to=2026-12-03&limit=2&before=' + p1.events[1].id)).json();
    expect(p2.events.map((e: any) => e.kind)).toEqual(['mgr', 'pay']);
  });

  it('is for the back-office only', async () => {
    expect((await get(cashier, '/api/journal')).statusCode).toBe(403);
  });
});
