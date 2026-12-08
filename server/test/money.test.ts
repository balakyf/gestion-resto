import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

const bill = (src: string, recv: number, o: Record<string, unknown> = {}) => ({ id: src + '-p' + Math.random().toString(36).slice(2, 6), src, w: 'kossi', status: 'paid', recv, doc: 'ticket', lines: [{ name: 'faux', qty: 1, unit: 1 }], ...o });

describe('payments and till shift', () => {
  let app: FastifyInstance, waiter: string, cashier: string, manager: string;
  const openShift = (float = 20000) => post(app, cashier, cs({ shift: { closed: false, float } }, { shift: null }));
  const sendE1 = () => post(app, manager, cs({ 'order:E1': order([line({ qty: 1, unit: 7500 }), line({ id: 'pils', name: 'Pils', qty: 2, unit: 1000, dest: 'bar' }), line({ qty: 1, unit: 4000, status: 'cancelled' })], { bill: { mode: 'print', at: 1 } }) }, { 'order:E1': null }));
  const pay = (recv: number, extra: Record<string, unknown> = {}, who = cashier) => { const b = bill('E1', recv, extra); return post(app, who, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null, 'order:E1': 1 }, { del: ['order:E1'] })).then(r => ({ r, b })); };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('akossiwa', ['caisse'], ['tiroir']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); cashier = await login(app, 'akossiwa'); manager = await login(app, 'selom');
    await sendE1();
  });
  afterAll(async () => { await pool.end(); });

  it('[RF 3] paying with no open till is refused', async () => {
    const { r } = await pay(20000);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Ouvrez la caisse avant d’encaisser');
  });

  it('[RF 3] paying with less cash than the total is refused', async () => {
    await openShift();
    const { r } = await pay(9000);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Montant reçu insuffisant');
  });

  it('the server computes the total from the order, numbers the ticket and removes the order', async () => {
    await openShift();
    const { r, b } = await pay(10000);
    expect(r.statusCode).toBe(200);
    const a = r.json().assigned['paid:' + b.id];
    expect(a).toMatchObject({ total: 9500, change: 500, cashier: 'Akossiwa T.' });
    expect(a.ticket).toBeGreaterThanOrEqual(100000);
    expect(a.ticket).toBeLessThanOrEqual(999999);
    const s = await state(app, cashier);
    expect(s.data.orders.E1).toBeUndefined();
    expect(s.data.paid[0]).toMatchObject({ id: b.id, ticket: a.ticket, total: 9500, change: 500, src: 'E1' });
    expect(s.data.paid[0].lines.map((l: any) => l.name)).toEqual(['Poulet braisé', 'Pils']);
  });

  it('the payment answer carries the lines and discount the server billed, so the printed ticket matches', async () => {
    await openShift();
    const { r, b } = await pay(10000);
    const a = r.json().assigned['paid:' + b.id];
    expect(a.lines.map((l: any) => [l.name, l.qty, l.unit])).toEqual([['Poulet braisé', 1, 7500], ['Pils', 2, 1000]]);
    expect(a.discount).toBeNull();
  });

  it('paid lines keep the item id and where it was prepared, for the sales split', async () => {
    await openShift();
    await pay(10000);
    const s = await state(app, cashier);
    expect(s.data.paid[0].lines.map((l: any) => [l.id, l.dest])).toEqual([['poulet', 'cuisine'], ['pils', 'bar']]);
  });

  it('the discount is subtracted from the total', async () => {
    await openShift();
    const disc = order([line({ qty: 1, unit: 7500 }), line({ id: 'pils', name: 'Pils', qty: 2, unit: 1000, dest: 'bar' })], { bill: { mode: 'print', at: 1 }, discount: { label: '10 %', amount: 950, reason: 'Fidélité' } });
    expect((await post(app, manager, cs({ 'order:E1': disc }, { 'order:E1': 1 }))).statusCode).toBe(200);
    const b = bill('E1', 9000);
    const r = await post(app, cashier, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null, 'order:E1': 2 }, { del: ['order:E1'] }));
    expect(r.json().assigned['paid:' + b.id].total).toBe(8550);
  });

  it('tickets get random 6-digit numbers, never the same twice', async () => {
    await openShift();
    const first = (await pay(9500)).r.json();
    const rev = (await post(app, waiter, cs({ 'order:E1': order([line({ id: 'pils', name: 'Pils', qty: 1, unit: 1000, dest: 'bar' })]) }, { 'order:E1': null }))).json().revs['order:E1'];
    const b = bill('E1', 1000);
    const second = (await post(app, cashier, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null, 'order:E1': rev }, { del: ['order:E1'] }))).json();
    const t1 = (Object.values(first.assigned)[0] as any).ticket, t2 = (Object.values(second.assigned)[0] as any).ticket;
    for (const t of [t1, t2]) expect(String(t)).toMatch(/^[1-9]\d{5}$/);
    expect(t2).not.toBe(t1);
  });

  it('one change cannot record two payments for the same order', async () => {
    await openShift();
    const a = bill('E1', 10000), b = bill('E1', 10000);
    const r = await post(app, cashier, cs({ ['paid:' + a.id]: a, ['paid:' + b.id]: b }, { ['paid:' + a.id]: null, ['paid:' + b.id]: null, 'order:E1': 1 }, { del: ['order:E1'] }));
    expect(r.statusCode).toBe(400);
  });

  it('a payment sent while the till is being closed waits, then is refused instead of joining the closed till', async () => {
    await openShift();
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT id FROM shifts WHERE closed_at IS NULL FOR UPDATE');
      await c.query('UPDATE shifts SET closed_at = now() WHERE closed_at IS NULL');
      const p = pay(10000);
      await new Promise(r => setTimeout(r, 300));
      await c.query('COMMIT');
      const { r } = await p;
      expect(r.statusCode).toBe(400);
      expect(r.json().error).toBe('Ouvrez la caisse avant d’encaisser');
    } finally { c.release(); }
  });

  it('a payment must remove its order in the same change', async () => {
    await openShift();
    const b = bill('E1', 20000);
    const r = await post(app, cashier, cs({ ['paid:' + b.id]: b }, { ['paid:' + b.id]: null }));
    expect(r.statusCode).toBe(400);
  });

  it('a waiter cannot record a payment', async () => {
    await openShift();
    const { r } = await pay(20000, {}, waiter);
    expect(r.statusCode).toBe(403);
  });

  it('a bill cannot go on a tab that does not exist', async () => {
    await openShift();
    const { r } = await pay(0, { onTab: 'M. Lawson' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Ardoise introuvable : choisissez un client ou un membre du personnel');
  });

  it('a paid ticket cannot be edited, only cancelled by a manager with a reason', async () => {
    await openShift();
    const { b } = await pay(10000);
    const key = 'paid:' + b.id;
    const edit = await post(app, manager, cs({ [key]: { ...b, recv: 50000 } }, { [key]: 1 }));
    expect(edit.statusCode).toBe(403);
    const byCashier = await post(app, cashier, cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: 1 }));
    expect(byCashier.statusCode).toBe(403);
    const noReason = await post(app, manager, cs({ [key]: { ...b, status: 'cancelled' } }, { [key]: 1 }));
    expect(noReason.statusCode).toBe(400);
    const ok = await post(app, manager, cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur de table' } }, { [key]: 1 }));
    expect(ok.statusCode).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.paid[0]).toMatchObject({ status: 'cancelled', cancelReason: 'Erreur de table', cancelledBy: 'Selom T.', ticket: expect.any(Number), total: 9500 });
    const del = await post(app, manager, cs({}, { [key]: 2 }, { del: [key] }));
    expect(del.statusCode).toBe(403);
  });

  it('the cashier can cancel a ticket with the manager’s username and password', async () => {
    await openShift();
    const { b } = await pay(10000);
    const key = 'paid:' + b.id;
    const wrong = await post(app, cashier, cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: 1 }, { auth: { user: 'selom', password: 'nope' } }));
    expect(wrong.statusCode).toBe(403);
    const notMgr = await post(app, cashier, cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: 1 }, { auth: { user: 'akossiwa', password: 'secret123' } }));
    expect(notMgr.statusCode).toBe(403);
    const ok = await post(app, cashier, cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur' } }, { [key]: 1 }, { auth: { user: 'selom', password: 'secret123' } }));
    expect(ok.statusCode).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.paid[0]).toMatchObject({ status: 'cancelled', cancelReason: 'Erreur', cancelledBy: 'Selom T.' });
  });

  it('cancelling a ticket with the manager’s password can put its bill back to pay in the same change', async () => {
    await openShift();
    const { b } = await pay(10000);
    const key = 'paid:' + b.id;
    const back = order([line({ uid: 'E1-R1-0', status: 'served' }), line({ uid: 'E1-R1-1', id: 'pils', name: 'Pils', qty: 2, unit: 1000, dest: 'bar', status: 'served' })], { w: null, bill: { mode: 'print', at: 1, reopened: 1 } });
    const body = (auth?: unknown) => cs({ [key]: { ...b, status: 'cancelled', cancelReason: 'Erreur' }, 'order:E1-R1': back }, { [key]: 1, 'order:E1-R1': null }, auth ? { auth } : {});
    expect((await post(app, cashier, body())).statusCode).toBe(403);
    expect((await post(app, cashier, body({ user: 'selom', password: 'secret123' }))).statusCode).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.orders['E1-R1'].lines.map((l: any) => l.status)).toEqual(['served', 'served']);
  });

  it('opening and closing the till return the server values in assigned', async () => {
    const r = await openShift(15000);
    expect(r.json().assigned.shift).toMatchObject({ closed: false, float: 15000, openedBy: 'Akossiwa T.' });
    expect(r.json().assigned.shift.id).toBeGreaterThan(0);
    expect(r.json().assigned.shift.openedAt).toBeGreaterThan(0);
    const s = await state(app, cashier);
    const c = await post(app, cashier, cs({ shift: { ...s.data.shift, closed: true, counted: 15000 } }, { shift: s.revs.shift }));
    expect(c.json().assigned.shift).toMatchObject({ closed: true, expected: 15000, counted: 15000, gap: 0, closedBy: 'Akossiwa T.' });
  });

  it('closing the till computes expected cash without cancelled tickets, and the gap', async () => {
    await openShift(20000);
    await pay(10000);
    const rev = (await post(app, waiter, cs({ 'order:E1': order([line({ id: 'riz', name: 'Riz gras', qty: 1, unit: 3000 })]) }, { 'order:E1': null }))).json().revs['order:E1'];
    const b2 = bill('E1', 3000);
    expect((await post(app, cashier, cs({ ['paid:' + b2.id]: b2 }, { ['paid:' + b2.id]: null, 'order:E1': rev }, { del: ['order:E1'] }))).statusCode).toBe(200);
    await post(app, manager, cs({ ['paid:' + b2.id]: { ...b2, status: 'cancelled', cancelReason: 'Test' } }, { ['paid:' + b2.id]: 1 }));
    const s0 = await state(app, cashier);
    const r = await post(app, cashier, cs({ shift: { ...s0.data.shift, closed: true, counted: 29000 } }, { shift: s0.revs.shift }));
    expect(r.statusCode).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.shift).toMatchObject({ closed: true, float: 20000, expected: 29500, counted: 29000, gap: -500 });
  });

  it('a second till cannot be opened while one is open', async () => {
    await openShift();
    const s = await state(app, cashier);
    const r = await post(app, manager, cs({ shift: { closed: false, float: 5000 } }, { shift: s.revs.shift }));
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toBe('Une caisse est déjà ouverte');
  });

  it('after closing, a new till can be opened and the snapshot only lists its payments', async () => {
    await openShift();
    await pay(10000);
    let s = await state(app, cashier);
    await post(app, cashier, cs({ shift: { ...s.data.shift, closed: true, counted: 29500 } }, { shift: s.revs.shift }));
    s = await state(app, cashier);
    const r = await post(app, cashier, cs({ shift: { closed: false, float: 10000 } }, { shift: s.revs.shift }));
    expect(r.statusCode).toBe(200);
    s = await state(app, cashier);
    expect(s.data.shift).toMatchObject({ closed: false, float: 10000 });
    expect(s.data.paid).toEqual([]);
  });
});
