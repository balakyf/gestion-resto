import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { changedLines } from '../src/times.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('the till manages the waiters’ live orders', () => {
  let app: FastifyInstance, waiter: string, till: string, manager: string;
  const create = (lines: unknown[], o: Record<string, unknown> = {}) => post(app, waiter, cs({ 'order:E1': order(lines, o) }, { 'order:E1': null }));
  const edit = async (who: string, fn: (o: any) => void) => {
    const s = await state(app, who), o = structuredClone(s.data.orders.E1);
    fn(o);
    return post(app, who, cs({ 'order:E1': o }, { 'order:E1': s.revs['order:E1'] }));
  };
  const e1 = async () => (await state(app, till)).data.orders.E1;

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('afi', ['tablette']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('esi', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); till = await login(app, 'esi'); manager = await login(app, 'selom');
  });
  afterAll(async () => { await pool.end(); });

  it('accepts or refuses a cancellation request', async () => {
    await create([line({ uid: 'a' }), line({ uid: 'b' })]);
    expect((await edit(waiter, o => { for (const l of o.lines) { l.prev = l.status; l.status = 'cancelReq'; l.reason = 'Erreur de saisie'; } })).statusCode).toBe(200);
    expect((await edit(till, o => { o.lines[0].status = 'cancelled'; o.lines[1].status = 'sent'; })).statusCode).toBe(200);
    expect((await e1()).lines.map((l: any) => l.status)).toEqual(['cancelled', 'sent']);
  });

  it('cancels a dish already served, but never brings a cancelled one back', async () => {
    await create([line({ uid: 'a' })]);
    await edit(manager, o => { o.lines[0].status = 'served'; });
    expect((await edit(till, o => { o.lines[0].status = 'cancelled'; })).statusCode).toBe(200);
    expect((await edit(till, o => { o.lines[0].status = 'sent'; })).statusCode).toBe(403);
    expect((await edit(till, o => { o.lines[0].qty = 3; })).statusCode).toBe(403);
  });

  it('lowers a quantity only when the rest stays on the order as cancelled', async () => {
    await create([line({ uid: 'a', qty: 3 })]);
    expect((await edit(till, o => { o.lines[0].qty = 1; })).statusCode).toBe(403);
    expect((await edit(till, o => { o.lines[0].qty = 1; o.lines.push({ ...o.lines[0], uid: 'm1', qty: 1, status: 'cancelled' }); })).statusCode).toBe(403);
    expect((await edit(till, o => { o.lines[0].qty = 1; o.lines.push({ ...o.lines[0], uid: 'm1', qty: 2, unit: 4000, status: 'cancelled' }); })).statusCode).toBe(403);
    expect((await edit(till, o => { o.lines[0].qty = 1; o.lines.push({ ...o.lines[0], uid: 'm1', qty: 2, status: 'cancelled' }); })).statusCode).toBe(200);
    // a cancelled line out of nowhere is refused too
    expect((await edit(till, o => { o.lines.push(line({ uid: 'x', status: 'cancelled' })); })).statusCode).toBe(403);
    // and a line cannot simply leave the order
    expect((await edit(till, o => { o.lines = o.lines.slice(1); })).statusCode).toBe(403);
  });

  it('raises a quantity the kitchen has not accepted yet; after that it adds a new line', async () => {
    await create([line({ uid: 'a' })]);
    expect((await edit(till, o => { o.lines[0].qty = 2; })).statusCode).toBe(200);
    await edit(manager, o => { o.lines[0].status = 'prep'; });
    expect((await edit(till, o => { o.lines[0].qty = 3; })).statusCode).toBe(403);
    expect((await edit(till, o => { o.lines.push({ ...o.lines[0], uid: 'm1', qty: 1, status: 'sent' }); })).statusCode).toBe(200);
  });

  it('adds a dish at the menu price only, and changes no price and no fee', async () => {
    await create([line({ uid: 'a' })]);
    expect((await edit(till, o => { o.lines.push(line({ id: 'riz', name: 'Riz gras', unit: 3000, detail: '' })); })).statusCode).toBe(200);
    expect((await edit(till, o => { o.lines.push(line({ id: 'riz', name: 'Riz gras', unit: 100, detail: '' })); })).statusCode).toBe(400);
    expect((await edit(till, o => { o.lines[0].unit = 4000; })).statusCode).toBe(403);
    expect((await edit(till, o => { o.fee = 500; })).statusCode).toBe(403);
  });

  it('hands a table to someone who works on the tablet', async () => {
    await create([line({ uid: 'a' })]);
    expect((await edit(till, o => { o.w = 'ama'; })).statusCode).toBe(403);
    expect((await edit(till, o => { o.w = 'afi'; })).statusCode).toBe(200);
  });

  it('moves a table with its discount, but gives no discount without the manager', async () => {
    const d = { label: '10 %', amount: 750, reason: 'Geste', by: 'Selom T.' };
    await create([line({ uid: 'a' }), line({ uid: 'b', status: 'draft' })]);
    expect((await edit(till, o => { o.discount = d; })).statusCode).toBe(403);
    expect((await edit(manager, o => { o.discount = d; })).statusCode).toBe(200);
    const s = await state(app, till), o = s.data.orders.E1, base = { 'order:E1': s.revs['order:E1'], 'order:E9': null };
    const move = (v: object) => post(app, till, cs({ 'order:E9': { ...o, movedFrom: 'E1', ...v } }, base, { del: ['order:E1'] }));
    expect((await move({ discount: { ...o.discount, amount: 5000 } })).statusCode).toBe(403);
    expect((await move({ lines: [line({ uid: 'z' })] })).statusCode).toBe(403);
    expect((await move({})).statusCode).toBe(200);
    const after = (await state(app, till)).data.orders;
    expect(after.E1).toBeUndefined();
    expect(after.E9.discount).toEqual(o.discount);
  });

  it('cancels a whole order: the table is free and its dishes count as cancelled in the service times', async () => {
    await create([line({ uid: 'a' }), line({ uid: 'b', status: 'draft' })]);
    const s = await state(app, till);
    const r = await post(app, till, cs({ 'alert:v1': { id: 'v1', kind: 'void', table: 'E1', at: Date.now(), status: 'done', lines: [] } }, { 'alert:v1': null, 'order:E1': s.revs['order:E1'] },
      { del: ['order:E1'], events: [{ kind: 'mgr', tid: 'E1', text: 'Commande annulée · Table E1' }] }));
    expect(r.statusCode).toBe(200);
    expect(await e1()).toBeUndefined();
    let row: any;
    for (let i = 0; i < 40 && !row?.cancelled; i++) { await new Promise(f => setTimeout(f, 50)); row = (await pool.query(`SELECT cancelled, cancelled_at FROM line_stats WHERE uid = 'a'`)).rows[0]; }
    expect(row.cancelled).toBe(true);
    expect(row.cancelled_at).not.toBeNull();
    expect((await pool.query(`SELECT 1 FROM line_stats WHERE uid = 'b'`)).rows.length).toBe(0);
  });

  it('a paid order is not taken for a cancelled one', () => {
    const o = order([line({ uid: 'a', status: 'served' })]);
    expect(changedLines({ set: {}, del: ['order:E1'], prev: { 'order:E1': o } })).toEqual([]);
  });
});
