import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { tillSums } from '../src/cash.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, ALL_ACCESS, ALL_PERMS } from './helpers.js';

const DAY = 86400000, H = 3600000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

describe('late sales typed in by the manager', () => {
  let app: FastifyInstance, manager: string, cashier: string;
  let n = 0;
  const call = (cookie: string, url: string, payload?: unknown) =>
    app.inject({ method: payload === undefined ? 'GET' : 'POST', url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const add = (b: Record<string, unknown> = {}, who = manager) => call(who, '/api/late-sales', {
    id: 'late-test-' + ++n, at: Date.now() - 2 * DAY,
    lines: [{ id: 'poulet', qty: 2, sel: { 0: [1], 1: [0] } }, { id: 'pils', qty: 3, sel: { 0: [0] } }], ...b,
  });
  const openShift = () => post(app, cashier, cs({ shift: { closed: false, float: 10000 } }, { shift: null }));

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('akossiwa', ['caisse'], ['tiroir']);
    await mkStaff('kossi', ['tablette']);
    manager = await login(app, 'selom'); cashier = await login(app, 'akossiwa');
  });
  afterAll(async () => { await pool.end(); });

  it('records a ticket priced from the menu, on the day it really happened, outside any cash count', async () => {
    const at = Date.now() - 2 * DAY;
    const r = await add({ at, w: 'kossi', g: 4, note: 'Coupure internet', lines: [{ id: 'poulet', qty: 2, sel: { 0: [1], 1: [0] }, unit: 1 }, { id: 'pils', qty: 3, sel: { 0: [0] } }] });
    expect(r.statusCode, r.body).toBe(200);
    const sale = r.json().sale;
    expect(sale).toMatchObject({ total: 18000, paidAt: at, w: 'kossi', g: 4, status: 'paid', shiftId: null, cashier: 'Selom T.', late: { by: 'Selom T.', note: 'Coupure internet' } });
    expect(sale.lines.map((l: any) => [l.name, l.qty, l.detail, l.unit, l.dest])).toEqual([['Poulet braisé', 2, 'Entier · Attiéké', 7500, 'cuisine'], ['Pils', 3, 'Grand 65 cl', 1000, 'bar']]);
    expect(sale.ticket).toBeGreaterThan(0);
    const row = (await pool.query('SELECT shift_id, total, paid_at FROM payments WHERE id = $1', [sale.id])).rows[0];
    expect(row.shift_id).toBeNull();
    expect(new Date(row.paid_at).getTime()).toBe(at);

    const rep = (await call(manager, '/api/reports?from=' + isoDay(Date.now() - 5 * DAY) + '&to=' + isoDay(Date.now() - DAY))).json();
    expect(rep.totals).toMatchObject({ net: 18000, tickets: 1, cui: 15000, bar: 3000 });
    const log = await pool.query(`SELECT kind, text FROM activity_log`);
    expect(log.rows[0].kind).toBe('pay');
    expect(log.rows[0].text).toMatch(/^Vente ajoutée après coup · ticket \d+ du .* · 18 000 F · hors caisse · Coupure internet$/);
  });

  it('joins the open cash session when the sale happened during it, so the closing count expects its cash', async () => {
    await openShift();
    const sid = (await pool.query(`UPDATE shifts SET opened_at = now() - interval '2 hours' WHERE closed_at IS NULL RETURNING id`)).rows[0].id;
    const during = (await add({ at: Date.now() - 60000 })).json().sale;
    expect(during.shiftId).toBe(sid);
    const before = (await add({ at: Date.now() - DAY })).json().sale;
    expect(before.shiftId).toBeNull();
    const c = await pool.connect();
    try { expect((await tillSums(c, sid)).expected).toBe(10000 + 18000); } finally { c.release(); }
    // the till sees the ticket of its session, not the other one
    const paid = (await state(app, cashier)).data.paid.map((p: any) => p.id);
    expect(paid).toEqual([during.id]);
  });

  it('is sent once even when sent twice', async () => {
    const a = (await add({ id: 'late-retry-1' })).json().sale;
    const b = (await add({ id: 'late-retry-1', lines: [{ id: 'riz', qty: 1 }] })).json().sale;
    expect(b.ticket).toBe(a.ticket);
    expect(b.total).toBe(18000);
    expect((await pool.query('SELECT count(*)::int AS n FROM payments')).rows[0].n).toBe(1);
  });

  it('checks who, when and what', async () => {
    expect((await add({}, cashier)).statusCode).toBe(403);
    expect((await add({ at: Date.now() + H })).json().error).toBe('La vente est dans le futur.');
    expect((await add({ at: Date.now() - 40 * DAY })).json().error).toBe('Une vente de plus de 31 jours ne peut plus être ajoutée.');
    expect((await add({ at: null })).json().error).toBe('Indiquez la date et l’heure de la vente.');
    expect((await add({ lines: [] })).json().error).toBe('Ajoutez au moins un article.');
    expect((await add({ lines: [{ id: 'nope', qty: 1 }] })).json().error).toBe('Un article n’est plus à la carte : retirez-le du ticket.');
    expect((await add({ lines: [{ id: 'riz', qty: 0 }] })).statusCode).toBe(400);
    expect((await add({ lines: [{ id: 'poulet', qty: 1 }] })).statusCode).toBe(400); // portion required
    expect((await add({ w: 'personne' })).json().error).toBe('Serveur inconnu.');
    expect((await add({ id: 'x' })).statusCode).toBe(400);
    expect((await pool.query('SELECT count(*)::int AS n FROM payments')).rows[0].n).toBe(0);
  });

  it('lists the late sales and cancels one with a reason', async () => {
    const sale = (await add({ lines: [{ id: 'riz', qty: 2 }] })).json().sale;
    const list = (await call(manager, '/api/late-sales')).json();
    expect(list.sales.map((s: any) => [s.id, s.total, s.status])).toEqual([[sale.id, 6000, 'paid']]);
    expect((await call(cashier, '/api/late-sales')).statusCode).toBe(403);
    expect((await call(manager, '/api/late-sales/' + sale.id + '/cancel', { reason: ' ' })).json().error).toBe('Indiquez le motif de l’annulation.');
    const r = await call(manager, '/api/late-sales/' + sale.id + '/cancel', { reason: 'Saisie en double' });
    expect(r.json().sale).toMatchObject({ status: 'cancelled', cancelReason: 'Saisie en double', cancelledBy: 'Selom T.' });
    expect((await pool.query('SELECT status FROM payments WHERE id = $1', [sale.id])).rows[0].status).toBe('cancelled');
    expect((await call(manager, '/api/late-sales/ticket-inconnu/cancel', { reason: 'x' })).statusCode).toBe(404);
  });
});
