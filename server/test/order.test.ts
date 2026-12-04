import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('the server checks order lines (C2)', () => {
  let app: FastifyInstance, waiter: string, kitchen: string, manager: string, chef: string;
  const sent = line({ uid: 's1' });
  const create = (lines: unknown[], o: Record<string, unknown> = {}, who = () => waiter) => post(app, who(), cs({ 'order:E1': order(lines, o) }, { 'order:E1': null }));
  const edit = async (who: string, fn: (o: any) => void) => {
    const s = await state(app, who);
    const o = JSON.parse(JSON.stringify(s.data.orders.E1));
    fn(o);
    return post(app, who, cs({ 'order:E1': o }, { 'order:E1': s.revs['order:E1'] }));
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('chef', ['tablette'], ['annul', 'modif']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); kitchen = await login(app, 'ama'); manager = await login(app, 'selom'); chef = await login(app, 'chef');
  });
  afterAll(async () => { await pool.end(); });

  it('accepts lines whose price matches the menu, with a variant and add-ons', async () => {
    const r = await create([sent, line({ detail: 'Demi · Alloco · + Alloco · + Œuf', unit: 5300 }), line({ id: 'pils', name: 'Pils', unit: 800, dest: 'bar' }), line({ id: 'riz', name: 'Riz gras', unit: 3000, status: 'draft' })]);
    expect(r.statusCode).toBe(200);
  });

  it('refuses a new line whose price is not on the menu', async () => {
    const r = await create([line({ unit: 100 })]);
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Prix de Poulet braisé différent de la carte');
  });

  it('refuses an item that is not on the menu', async () => {
    const r = await create([line({ id: 'caviar', name: 'Caviar', unit: 100 })]);
    expect(r.statusCode).toBe(400);
  });

  it('refuses a wrong name or destination for a new line', async () => {
    expect((await create([line({ name: 'Riz' })])).statusCode).toBe(400);
    expect((await create([line({ dest: 'bar' })])).statusCode).toBe(400);
  });

  it('refuses a zero, negative or fractional quantity', async () => {
    for (const qty of [0, -2, 1.5, '3']) expect((await create([line({ qty })])).statusCode).toBe(400);
  });

  it('a waiter cannot change the price or quantity of a line already sent', async () => {
    await create([sent]);
    expect((await edit(waiter, o => { o.lines[0].unit = 4000; })).statusCode).toBe(403);
    expect((await edit(waiter, o => { o.lines[0].qty = 5; })).statusCode).toBe(403);
    expect((await edit(waiter, o => { o.lines[0].name = 'Riz gras'; })).statusCode).toBe(403);
  });

  it('a waiter cannot remove a line already sent, but can remove a draft', async () => {
    await create([sent, line({ uid: 'd1', status: 'draft' })]);
    expect((await edit(waiter, o => { o.lines = o.lines.filter((l: any) => l.uid !== 'd1'); })).statusCode).toBe(200);
    expect((await edit(waiter, o => { o.lines = []; })).statusCode).toBe(403);
  });

  it('a waiter cannot add a line straight as served or cancelled', async () => {
    expect((await create([line({ status: 'served' })])).statusCode).toBe(403);
    expect((await create([line({ status: 'cancelled' })])).statusCode).toBe(403);
  });

  it('only the kitchen, the bar or someone allowed to cancel can cancel a line', async () => {
    await create([sent]);
    expect((await edit(waiter, o => { o.lines[0].status = 'cancelled'; })).statusCode).toBe(403);
    expect((await edit(waiter, o => { o.lines[0].prev = 'sent'; o.lines[0].status = 'cancelReq'; })).statusCode).toBe(200);
    expect((await edit(kitchen, o => { o.lines[0].status = 'cancelled'; o.lines[0].unavail = true; })).statusCode).toBe(200);
    expect((await edit(waiter, o => { o.lines[0].status = 'sent'; })).statusCode).toBe(403);
  });

  it('a waiter with the cancel right can cancel a line', async () => {
    await create([sent]);
    expect((await edit(chef, o => { o.lines[0].status = 'cancelled'; })).statusCode).toBe(200);
  });

  it('the kitchen moves lines forward without touching prices', async () => {
    await create([sent]);
    expect((await edit(kitchen, o => { o.lines[0].status = 'prep'; })).statusCode).toBe(200);
    expect((await edit(kitchen, o => { o.lines[0].status = 'ready'; o.ready = true; })).statusCode).toBe(200);
    expect((await edit(kitchen, o => { o.lines[0].unit = 1; })).statusCode).toBe(403);
  });

  it('handing a table to another waiter needs the right to edit other tables', async () => {
    await create([sent]);
    expect((await edit(waiter, o => { o.w = 'afi'; })).statusCode).toBe(403);
    expect((await edit(chef, o => { o.w = 'afi'; })).statusCode).toBe(200);
  });

  it('a delivery fee set at creation cannot be changed later except by the manager', async () => {
    expect((await create([sent], { kind: 'deliv', fee: 1000 })).statusCode).toBe(200);
    expect((await edit(waiter, o => { o.fee = 0; })).statusCode).toBe(403);
    expect((await edit(manager, o => { o.fee = 500; })).statusCode).toBe(200);
    expect((await post(app, waiter, cs({ 'order:E2': order([sent], { kind: 'deliv', fee: -5 }) }, { 'order:E2': null }))).statusCode).toBe(400);
  });

  it('refuses two lines with the same identity', async () => {
    expect((await create([sent, { ...sent }])).statusCode).toBe(400);
  });

  it('a waiter cannot turn a sent line back into a draft (which could then be removed)', async () => {
    await create([sent]);
    expect((await edit(waiter, o => { o.lines[0].status = 'draft'; })).statusCode).toBe(403);
  });

  it('two tablets opening the same table at the same moment: the second gets a conflict, not an overwrite', async () => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`INSERT INTO entities(key, value, rev, updated_by) VALUES ('order:E1', $1, 1, 'afi')`, [JSON.stringify(order([line({ status: 'draft' })], { w: 'afi' }))]);
      const p = create([line({ status: 'draft' })]);
      await new Promise(r => setTimeout(r, 300));
      await c.query('COMMIT');
      expect((await p).statusCode).toBe(409);
      expect((await state(app, waiter)).data.orders.E1.w).toBe('afi');
    } finally { c.release(); }
  });

  it('the manager can change sent lines (corrections from the back-office)', async () => {
    await create([sent]);
    expect((await edit(manager, o => { o.lines[0].qty = 2; o.lines.push({ ...o.lines[0], uid: 'm1', qty: 1, status: 'cancelled' }); })).statusCode).toBe(200);
  });
});
