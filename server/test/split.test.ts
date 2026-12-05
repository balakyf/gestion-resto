import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('split, transfer and merge bills; hand tables over', () => {
  let app: FastifyInstance, kossi: string, afi: string, cook: string, cashier: string, manager: string;
  /** the change the tablet sends: every order it touched, with the revision it read */
  const change = async (who: string, fn: (orders: Record<string, any>) => void) => {
    const s = await state(app, who);
    const orders = JSON.parse(JSON.stringify(s.data.orders));
    const before = Object.keys(orders);
    fn(orders);
    const set: Record<string, unknown> = {}, base: Record<string, number | null> = {}, del: string[] = [];
    for (const k of Object.keys(orders)) if (JSON.stringify(orders[k]) !== JSON.stringify(s.data.orders[k])) { set['order:' + k] = orders[k]; base['order:' + k] = s.revs['order:' + k] ?? null; }
    for (const k of before) if (!orders[k]) { del.push('order:' + k); base['order:' + k] = s.revs['order:' + k]; }
    return post(app, who, cs(set, base, { del }));
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('afi', ['tablette']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('awa', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    kossi = await login(app, 'kossi'); afi = await login(app, 'afi'); cook = await login(app, 'ama'); cashier = await login(app, 'awa'); manager = await login(app, 'selom');
    const r = await post(app, manager, cs({
      'order:E1': order([line({ uid: 'p1', qty: 3 }), line({ uid: 'b1', id: 'pils', name: 'Pils', qty: 2, detail: 'Grand 65 cl', unit: 1000, dest: 'bar', status: 'served' })], { bill: { mode: 'print', at: 1 } }),
      'order:E2': order([line({ uid: 'r1', id: 'riz', name: 'Riz gras', unit: 3000, detail: '' })]),
      'order:E3': order([line({ uid: 'x1', id: 'riz', name: 'Riz gras', unit: 3000, detail: '' })], { w: 'afi' }),
    }, { 'order:E1': null, 'order:E2': null, 'order:E3': null }));
    // set up by the manager: a line already served, and E3 in Afi's name
    expect(r.statusCode, r.body).toBe(200);
  });
  afterAll(async () => { await pool.end(); });

  it('a waiter splits part of a line onto a new bill, which the cashier takes on its own', async () => {
    const r = await change(kossi, o => {
      const p1 = o.E1.lines[0];
      p1.qty = 2;
      o['E1-B'] = order([{ ...p1, uid: 'p1~a', qty: 1 }, o.E1.lines[1]], { g: 1, bill: null });
      o.E1.lines = [p1]; o.E1.bill = null;
    });
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, kossi);
    expect(s.data.orders['E1-B'].lines.map((l: any) => [l.uid, l.qty, l.status])).toEqual([['p1~a', 1, 'sent'], ['b1', 2, 'served']]);
    expect(s.data.orders.E1.lines.map((l: any) => [l.uid, l.qty])).toEqual([['p1', 2]]);
    // the new bill is paid alone
    expect((await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }))).statusCode).toBe(200);
    const s2 = await state(app, cashier);
    const pay = await post(app, cashier, cs({ 'paid:t1': { id: 't1', src: 'E1-B', w: 'kossi', recv: 20000, doc: 'ticket', lines: [] } }, { 'paid:t1': null, 'order:E1-B': s2.revs['order:E1-B'] }, { del: ['order:E1-B'] }));
    expect(pay.statusCode, pay.body).toBe(200);
    expect((await state(app, cashier)).data.paid[0].total).toBe(7500 + 2000);
  });

  it('the parts of a line must keep its item, price and status, and add up to its quantity', async () => {
    const piece = (o: Record<string, any>, extra: Record<string, unknown>, keep = 2) => {
      const p1 = o.E1.lines[0];
      o['E1-B'] = order([{ ...p1, uid: 'p1~a', qty: 1, ...extra }]);
      p1.qty = keep;
    };
    expect((await change(kossi, o => piece(o, { unit: 4000 }))).statusCode).toBe(403);
    expect((await change(kossi, o => piece(o, { status: 'served' }))).statusCode).toBe(403);
    expect((await change(kossi, o => piece(o, { detail: 'Demi · Alloco' }))).statusCode).toBe(403);
    expect((await change(kossi, o => piece(o, {}, 1))).statusCode).toBe(403);
    expect((await change(kossi, o => piece(o, { qty: 2 }, 2))).statusCode).toBe(403);
    // a line cannot sit on two bills at once
    expect((await change(kossi, o => { o['E1-B'] = order([o.E1.lines[0]]); o.E1.g = 3; })).statusCode).toBe(400);
  });

  it('a waiter moves a whole table to a free one, or merges it into another of theirs', async () => {
    let r = await change(kossi, o => { o.E5 = { ...o.E1, movedFrom: 'E1', movedAt: Date.now() }; delete o.E1; });
    expect(r.statusCode, r.body).toBe(200);
    r = await change(kossi, o => { o.E2.lines.push(...o.E5.lines); o.E2.g += o.E5.g; delete o.E5; });
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, kossi);
    expect(Object.keys(s.data.orders).sort()).toEqual(['E2', 'E3']);
    expect(s.data.orders.E2.lines.map((l: any) => l.uid)).toEqual(['r1', 'p1', 'b1']);
  });

  it('a waiter moves nothing into or out of a colleague’s table', async () => {
    expect((await change(kossi, o => { o.E3.lines.push(o.E1.lines.pop()); })).statusCode).toBe(403);
    expect((await change(kossi, o => { o.E2.lines.push(o.E3.lines.pop()); })).statusCode).toBe(403);
    expect((await change(afi, o => { o.E3.lines.push(o.E1.lines.pop()); })).statusCode).toBe(403);
    // closing a table whose lines went nowhere stays refused
    expect((await change(kossi, o => { delete o.E2; })).statusCode).toBe(403);
    // the manager may
    expect((await change(manager, o => { o.E3.lines.push(o.E1.lines.pop()); })).statusCode).toBe(200);
  });

  it('the kitchen keeps working on a line that moved', async () => {
    expect((await change(kossi, o => { o.E2.lines.push(o.E1.lines.shift()); })).statusCode).toBe(200);
    const r = await change(cook, o => { o.E2.lines[1].status = 'ready'; });
    expect(r.statusCode, r.body).toBe(200);
  });

  it('a waiter hands their own tables to a colleague on the tablet, never someone else’s', async () => {
    expect((await change(kossi, o => { o.E1.w = 'afi'; o.E2.w = 'afi'; o.E1.passBy = 'kossi'; })).statusCode).toBe(200);
    expect((await change(afi, o => { o.E1.w = 'kossi'; })).statusCode).toBe(200);
    expect((await change(kossi, o => { o.E1.w = 'ama'; })).statusCode).toBe(403);
    expect((await change(kossi, o => { o.E1.w = 'nobody'; })).statusCode).toBe(403);
    expect((await change(kossi, o => { o.E3.w = 'kossi'; })).statusCode).toBe(403);
  });
});
