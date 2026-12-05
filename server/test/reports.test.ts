import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('reports', () => {
  let app: FastifyInstance, manager: string, cashier: string, viewer: string;
  let n = 0;
  const get = (cookie: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie } });
  /** a ticket paid at a Lomé local time (UTC+0) */
  const paid = async (at: string, lines: { id: string; name: string; dest: string; qty: number; unit: number }[], o: { total?: number; status?: string; g?: number; method?: string } = {}) => {
    n += 1;
    const sub = lines.reduce((s, l) => s + l.qty * l.unit, 0);
    const total = o.total ?? sub;
    const rec = { id: 'p' + n, src: 'E' + n, w: 'kossi', g: o.g ?? 2, lines, total, status: o.status || 'paid', ...(o.method ? { method: o.method } : {}) };
    await pool.query(`INSERT INTO payments(id, ticket_no, shift_id, total, cash, status, record, paid_at) VALUES ($1,$2,1,$3,$3,$4,$5,$6)`, ['p' + n, n, total, o.status || 'paid', rec, at + 'Z']);
  };
  const poulet = (qty = 1) => ({ id: 'poulet', name: 'Poulet braisé', dest: 'cuisine', qty, unit: 7500 });
  const pils = (qty = 1) => ({ id: 'pils', name: 'Pils', dest: 'bar', qty, unit: 1000 });

  beforeEach(async () => {
    n = 0;
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('akossiwa', ['caisse']);
    await mkStaff('ablavi', ['caisse'], ['rapports']);
    manager = await login(app, 'selom'); cashier = await login(app, 'akossiwa'); viewer = await login(app, 'ablavi');
    await pool.query(`INSERT INTO shifts(id, opened_by, float) VALUES (1, 'Test', 0)`);
  });
  afterAll(async () => { await pool.end(); });

  it('counts a night service on the day it started, and splits kitchen, bar and discounts', async () => {
    await paid('2026-12-06T20:00:00', [poulet(2), pils(3)], { total: 17000, g: 3 }); // 18 000 less a 1 000 discount
    await paid('2026-12-07T01:30:00', [pils(2)]); // after midnight: still the 6th
    await paid('2026-12-07T06:00:00', [poulet()]); // the 7th
    await paid('2026-12-06T21:00:00', [poulet()], { status: 'cancelled' });
    const r = await get(manager, '/api/reports?from=2026-12-06&to=2026-12-07');
    expect(r.statusCode, r.body).toBe(200);
    const rep = r.json();
    expect(rep.days.map((d: any) => [d.day, d.cui, d.bar, d.disc, d.net, d.tickets])).toEqual([
      ['2026-12-06', 15000, 5000, 1000, 19000, 2],
      ['2026-12-07', 7500, 0, 0, 7500, 1],
    ]);
    expect(rep.totals).toMatchObject({ cui: 22500, bar: 5000, disc: 1000, net: 26500, tickets: 3, covers: 7, cancelled: { n: 1, amount: 7500 } });
    expect(rep.totals.vat).toBe(Math.round(26500 * 18 / 118));
    expect(rep.totals.ht + rep.totals.vat).toBe(26500);
  });

  it('groups sales by menu category, with lines no longer on the menu kept apart', async () => {
    await paid('2026-12-06T20:00:00', [poulet(), pils(4), { id: 'gone', name: 'Ancien cocktail', dest: 'bar', qty: 1, unit: 2500 }, { id: 'fee', name: 'Frais de livraison', dest: 'cuisine', qty: 1, unit: 500 }]);
    const rep = (await get(manager, '/api/reports?from=2026-12-06')).json();
    expect(rep.cats.map((c: any) => [c.name, c.dest, c.amount])).toEqual([
      ['Grillades', 'cuisine', 7500], ['Bières', 'bar', 4000], ['Autres (bar)', 'bar', 2500], ['Frais de livraison', 'cuisine', 500],
    ]);
    expect(rep.items[0]).toMatchObject({ id: 'poulet', name: 'Poulet braisé', qty: 1, amount: 7500, cat: 'grillades' });
    expect(rep.items.find((i: any) => i.id === 'pils')).toMatchObject({ qty: 4, amount: 4000 });
  });

  it('takes the cost of goods, losses and gaps from the stock moves into the gross margin', async () => {
    await paid('2026-12-06T20:00:00', [poulet(), pils(2)]);
    await pool.query(`INSERT INTO stock_articles(id, record) VALUES ('a1', '{}'), ('a2', '{}')`);
    const mv = (type: string, art: string, loc: string, qty: number, cost: number, at: string) =>
      pool.query('INSERT INTO stock_moves(type, art, loc, qty, cost, at) VALUES ($1,$2,$3,$4,$5,$6)', [type, art, loc, qty, cost, at + 'Z']);
    await mv('vente', 'a1', 'bar', -2, 400, '2026-12-06T20:05:00');
    await mv('vente', 'a2', 'cui', -0.5, 3000, '2026-12-06T20:10:00');
    await mv('casse', 'a1', 'bar', -1, 400, '2026-12-06T22:00:00');
    await mv('inventaire', 'a1', 'bar', 1, 400, '2026-12-07T02:00:00'); // a gain at the count
    await mv('reception', 'a1', 'mag', 24, 400, '2026-12-06T10:00:00'); // a purchase is not a cost of sales
    await mv('vente', 'a1', 'bar', -5, 400, '2026-12-08T20:00:00'); // another day
    const rep = (await get(manager, '/api/reports?from=2026-12-06')).json();
    expect(rep.stock).toEqual({ cogsBar: 800, cogsCui: 1500, losses: 400, gaps: -400 });
    expect(rep.gross).toBe(rep.totals.ht - 800 - 1500 - 400 + 400);
  });

  it('sums takings by payment method, cash when none is given', async () => {
    await paid('2026-12-06T20:00:00', [poulet()]);
    await paid('2026-12-06T20:30:00', [pils(3)], { method: 'momo' });
    const rep = (await get(manager, '/api/reports?from=2026-12-06')).json();
    expect(rep.methods).toEqual({ cash: 7500, momo: 3000 });
  });

  it('lists the tickets of the range, cancelled ones included', async () => {
    await paid('2026-12-06T20:00:00', [poulet(), pils()], { total: 8000 });
    await paid('2026-12-06T21:00:00', [pils()], { status: 'cancelled' });
    await paid('2026-12-08T21:00:00', [pils()]);
    const r = (await get(manager, '/api/reports/tickets?from=2026-12-06&to=2026-12-07')).json();
    expect(r.tickets.map((t: any) => [t.ticket, t.sub, t.disc, t.total, t.status])).toEqual([[1, 8500, 500, 8000, 'paid'], [2, 1000, 0, 1000, 'cancelled']]);
  });

  it('is for the back-office or the « rapports » permission only, and checks the dates', async () => {
    expect((await get(cashier, '/api/reports')).statusCode).toBe(403);
    expect((await get(cashier, '/api/reports/tickets')).statusCode).toBe(403);
    expect((await get(viewer, '/api/reports')).statusCode).toBe(200);
    expect((await get(manager, '/api/reports?from=2026-12-07&to=2026-12-06')).statusCode).toBe(400);
    expect((await get(manager, '/api/reports?from=2024-01-01&to=2026-12-06')).statusCode).toBe(400);
    const today = (await get(manager, '/api/reports/today')).json().today;
    const rep = (await get(manager, '/api/reports?from=nonsense')).json();
    expect(rep.from).toBe(today);
    expect(rep.days).toHaveLength(1);
  });
});
