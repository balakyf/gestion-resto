import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('snapshot and changesets', () => {
  let app: FastifyInstance, waiter: string, kitchen: string, manager: string;
  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); kitchen = await login(app, 'ama'); manager = await login(app, 'selom');
  });
  afterAll(async () => { await pool.end(); });

  it('state requires a session', async () => {
    const r = await app.inject({ method: 'GET', url: '/api/state' });
    expect(r.statusCode).toBe(401);
  });

  it('a new order is stored with rev 1 and appears in the snapshot keyed by table', async () => {
    const r = await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    expect(r.statusCode).toBe(200);
    expect(r.json().revs['order:E1']).toBe(1);
    const s = await state(app, kitchen);
    expect(s.data.orders.E1.lines).toHaveLength(1);
    expect(s.revs['order:E1']).toBe(1);
    expect(s.me.id).toBe('ama');
  });

  it('[RF 1] a write based on a stale revision is refused with 409 and nothing is lost', async () => {
    const l = line();
    await post(app, waiter, cs({ 'order:E1': order([l]) }, { 'order:E1': null }));
    const ok = await post(app, kitchen, cs({ 'order:E1': order([{ ...l, status: 'prep' }]) }, { 'order:E1': 1 }));
    expect(ok.statusCode).toBe(200);
    const stale = await post(app, waiter, cs({ 'order:E1': order([l, line()]) }, { 'order:E1': 1 }));
    expect(stale.statusCode).toBe(409);
    expect(stale.json().conflict).toEqual(['order:E1']);
    const s = await state(app, waiter);
    expect(s.data.orders.E1.lines[0].status).toBe('prep');
    expect(s.revs['order:E1']).toBe(2);
  });

  it('a table closed and reopened never reuses an old revision, so a stale device gets a conflict', async () => {
    await post(app, waiter, cs({ 'order:E1': order([line({ status: 'draft' })]) }, { 'order:E1': null }));
    expect((await post(app, waiter, cs({}, { 'order:E1': 1 }, { del: ['order:E1'] }))).statusCode).toBe(200);
    const again = await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    expect(again.json().revs['order:E1']).toBeGreaterThan(1);
    const stale = await post(app, waiter, cs({ 'order:E1': order([line({ status: 'draft' })]) }, { 'order:E1': 1 }));
    expect(stale.statusCode).toBe(409);
  });

  it('[RF 1] creating an order that already exists is a conflict', async () => {
    await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    const r = await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    expect(r.statusCode).toBe(409);
  });

  it('[RF 2] the same changeset sent twice is applied once and answered the same', async () => {
    const body = cs({ 'order:E1': order([line()]) }, { 'order:E1': null });
    const a = await post(app, waiter, body);
    const b = await post(app, waiter, body);
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual(a.json());
    const s = await state(app, waiter);
    expect(s.revs['order:E1']).toBe(1);
  });

  it('a waiter cannot change the menu', async () => {
    const r = await post(app, waiter, cs({ carte: { cats: [], items: [] } }, { carte: 1 }));
    expect(r.statusCode).toBe(403);
  });

  it('the manager can save the menu, floor and settings', async () => {
    const r = await post(app, manager, cs({ carte: { cats: [{ id: 'plats', name: 'Plats', dest: 'cuisine' }], items: [] }, floor: { zones: [], tables: [] }, settings: { name: 'Au Village' } }, { carte: 1, floor: null, settings: null }));
    expect(r.statusCode).toBe(200);
    const s = await state(app, waiter);
    expect(s.data.carte.cats[0].id).toBe('plats');
    expect(s.data.carteRev).toBe(2);
    expect(s.data.settings.name).toBe('Au Village');
  });

  it('a table with an open order cannot be removed from the floor plan', async () => {
    const t = (id: string) => ({ id, zone: 'esp', seats: 4, shape: 'square' });
    const f = await post(app, manager, cs({ floor: { zones: [{ id: 'esp', name: 'Esplanade' }], tables: [t('E1'), t('E2')] } }, { floor: null }));
    expect(f.statusCode).toBe(200);
    await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    const busy = await post(app, manager, cs({ floor: { zones: [{ id: 'esp', name: 'Esplanade' }], tables: [t('E2')] } }, { floor: f.json().revs.floor }));
    expect(busy.statusCode).toBe(400);
    expect(busy.json().error).toContain('E1');
    const free = await post(app, manager, cs({ floor: { zones: [{ id: 'esp', name: 'Esplanade' }], tables: [t('E1')] } }, { floor: f.json().revs.floor }));
    expect(free.statusCode).toBe(200);
    // the other way round: a tablet that still shows E2 cannot open an order on it once it is gone
    const stale = await post(app, waiter, cs({ 'order:E2': order([line()]) }, { 'order:E2': null }));
    expect(stale.statusCode).toBe(400);
    expect(stale.json().error).toContain('E2');
  });

  it('a waiter cannot delete an order once a line was sent', async () => {
    await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    const r = await post(app, waiter, cs({}, { 'order:E1': 1 }, { del: ['order:E1'] }));
    expect(r.statusCode).toBe(403);
  });

  it('a waiter can delete an order that only has drafts', async () => {
    await post(app, waiter, cs({ 'order:E1': order([line({ status: 'draft' })]) }, { 'order:E1': null }));
    const r = await post(app, waiter, cs({}, { 'order:E1': 1 }, { del: ['order:E1'] }));
    expect(r.statusCode).toBe(200);
    expect((await state(app, waiter)).data.orders.E1).toBeUndefined();
  });

  it('the kitchen takes a phone order: creates it, sends it, and may drop its own unsent one', async () => {
    const take = order([line({ status: 'draft' })], { w: 'ama', kind: 'take', cust: { name: 'Koffi', tel: '90' } });
    expect((await post(app, kitchen, cs({ 'order:A-001': take }, { 'order:A-001': null }))).statusCode).toBe(200);
    // a draft-only order of a waiter stays the waiter's
    await post(app, waiter, cs({ 'order:E1': order([line({ status: 'draft' })]) }, { 'order:E1': null }));
    // E1's real version: A-001 was written first, so it is not 1 (a wrong one answers 409 before the rule runs)
    const s = await state(app, kitchen);
    expect((await post(app, kitchen, cs({}, { 'order:E1': s.revs['order:E1'] }, { del: ['order:E1'] }))).statusCode).toBe(403);
    expect((await post(app, kitchen, cs({}, { 'order:A-001': 1 }, { del: ['order:A-001'] }))).statusCode).toBe(200);
    const deliv = order([line({ status: 'sent' })], { w: 'ama', kind: 'deliv', fee: 1000, cust: { name: 'Koffi', tel: '90', addr: 'Bè' }, bill: { mode: 'counter', at: Date.now() } });
    expect((await post(app, kitchen, cs({ 'order:L-001': deliv }, { 'order:L-001': null }))).statusCode).toBe(200);
    const s2 = await state(app, kitchen);
    expect((await post(app, kitchen, cs({}, { 'order:L-001': s2.revs['order:L-001'] }, { del: ['order:L-001'] }))).statusCode).toBe(403);
  });

  it('the kitchen can mark an item sold out; the waiter cannot', async () => {
    const r = await post(app, kitchen, cs({ 'soldout:poulet': { out: true, at: 1, by: 'Ama', station: 'cuisine', name: 'Poulet braisé' } }, { 'soldout:poulet': null }));
    expect(r.statusCode).toBe(200);
    expect((await state(app, waiter)).data.menu.poulet.out).toBe(true);
    const w = await post(app, waiter, cs({}, { 'soldout:poulet': 1 }, { del: ['soldout:poulet'] }));
    expect(w.statusCode).toBe(403);
  });

  it('the till runs the bar: it can mark a drink sold out', async () => {
    await mkStaff('afi', ['caisse']);
    const till = await login(app, 'afi');
    const r = await post(app, till, cs({ 'soldout:pils': { out: true, at: 1, by: 'Afi', station: 'bar', name: 'Pils' } }, { 'soldout:pils': null }));
    expect(r.statusCode).toBe(200);
    expect((await post(app, till, cs({}, { 'soldout:pils': 1 }, { del: ['soldout:pils'] }))).statusCode).toBe(200);
  });

  it('alerts are writable by anyone and listed in the inbox', async () => {
    const r = await post(app, kitchen, cs({ 'alert:u1': { id: 'u1', kind: 'unavail', table: 'E1', status: 'new' } }, { 'alert:u1': null }));
    expect(r.statusCode).toBe(200);
    expect((await state(app, waiter)).data.inbox).toEqual([{ id: 'u1', kind: 'unavail', table: 'E1', status: 'new' }]);
  });

  it('a discount needs a manager password when the waiter or cashier sets it', async () => {
    const l = line();
    await post(app, waiter, cs({ 'order:E1': order([l]) }, { 'order:E1': null }));
    const withDisc = order([l], { discount: { label: '10 %', amount: 750, reason: 'Fidélité', by: 'x' } });
    const no = await post(app, waiter, cs({ 'order:E1': withDisc }, { 'order:E1': 1 }));
    expect(no.statusCode).toBe(403);
    expect(no.json().error).toBe('Mot de passe du manager requis');
    const bad = await post(app, waiter, cs({ 'order:E1': withDisc }, { 'order:E1': 1 }, { auth: { user: 'selom', password: 'wrong' } }));
    expect(bad.statusCode).toBe(403);
    const ok = await post(app, waiter, cs({ 'order:E1': withDisc }, { 'order:E1': 1 }, { auth: { user: 'selom', password: 'secret123' } }));
    expect(ok.statusCode).toBe(200);
    expect((await state(app, waiter)).data.orders.E1.discount.by).toBe('Selom T.');
  });

  it('events are logged under the signed-in user, not the name the screen sent', async () => {
    await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }, { events: [{ kind: 'send', text: 'Commande envoyée · Table E1', who: 'Quelqu’un', tid: 'E1' }] }));
    const s = await state(app, manager);
    expect(s.data.log.at(-1)).toMatchObject({ kind: 'send', text: 'Commande envoyée · Table E1', who: 'Kossi T.', tid: 'E1' });
  });

  it('a menu with many photos (a few MB) can be saved; a huge request gets a French message', async () => {
    const photo = 'data:image/jpeg;base64,' + 'A'.repeat(40000);
    const items = Array.from({ length: 80 }, (_, i) => ({ id: 'p' + i, cat: 'plats', name: 'Plat ' + i, price: 1000, groups: [], photo }));
    const ok = await post(app, manager, cs({ carte: { cats: [{ id: 'plats', name: 'Plats', dest: 'cuisine' }], items } }, { carte: 1 }));
    expect(ok.statusCode).toBe(200);
    const huge = await post(app, manager, cs({ settings: { x: 'A'.repeat(25 * 1024 * 1024) } }, { settings: null }));
    expect(huge.statusCode).toBe(413);
    expect(huge.json().error).toBe('Envoi trop volumineux : retirez ou réduisez des photos.');
  });

  it('unknown keys are refused', async () => {
    const r = await post(app, manager, cs({ 'stock': {} }, { stock: null }));
    expect(r.statusCode).toBe(400);
  });
});
