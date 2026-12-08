import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { tableKey, priced } from '../src/qr.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, ALL_ACCESS, ALL_PERMS, TEST_CARTE } from './helpers.js';

describe('menu QR', () => {
  let app: FastifyInstance, waiter: string, manager: string, k: string;
  const get = (url: string) => app.inject({ method: 'GET', url });
  const send = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, remoteAddress: '10.0.0.' + Math.floor(Math.random() * 200) });
  const pouletEntier = { id: 'poulet', qty: 1, sel: { 0: [1], 1: [0], 2: [1] }, note: 'bien cuit' };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); manager = await login(app, 'selom');
    const r = await post(app, manager, cs({ floor: { zones: [{ id: 'z1', name: 'Terrasse' }], tables: [{ id: 'E1', zone: 'z1', seats: 4 }, { id: 'E2', zone: 'z1', seats: 2 }] } }, { floor: null }));
    expect(r.statusCode, r.body).toBe(200);
    k = await tableKey('E1');
  });
  afterAll(async () => { await pool.end(); });

  it('the code works only for its own table, still on the floor plan', async () => {
    expect((await get('/api/qr/menu?t=E1&k=' + k)).statusCode).toBe(200);
    expect((await get('/api/qr/menu?t=E2&k=' + k)).statusCode).toBe(404);
    expect((await get('/api/qr/menu?t=E1&k=nope')).statusCode).toBe(404);
    expect((await get('/api/qr/menu?t=E9&k=' + await tableKey('E9'))).statusCode).toBe(404);
    // only the back-office reads the links to print
    expect((await app.inject({ method: 'GET', url: '/api/qr/links', headers: { cookie: waiter } })).statusCode).toBe(403);
    const links = (await app.inject({ method: 'GET', url: '/api/qr/links', headers: { cookie: manager } })).json().links;
    expect(links).toEqual([{ table: 'E1', zone: 'Terrasse', path: '/qr?t=E1&k=' + k }, { table: 'E2', zone: 'Terrasse', path: '/qr?t=E2&k=' + await tableKey('E2') }]);
  });

  it('shows the menu on sale, without the photos, and what is sold out', async () => {
    const s = await state(app, manager);
    const carte = JSON.parse(JSON.stringify(TEST_CARTE));
    carte.items[2].active = false;
    carte.items[0].photo = 'data:image/jpeg;base64,' + Buffer.from('jpeg!').toString('base64');
    await post(app, manager, cs({ carte, 'soldout:pils': { out: true, at: 1, by: 'Ama', station: 'bar', name: 'Pils' } }, { carte: s.revs.carte, 'soldout:pils': null }));
    const m = (await get('/api/qr/menu?t=E1&k=' + k)).json();
    expect(m).toMatchObject({ table: 'E1', zone: 'Terrasse', soldout: ['pils'], waiter: null });
    expect(m.items.map((i: any) => i.id)).toEqual(['poulet', 'pils']);
    expect(m.cats.map((c: any) => c.id)).toEqual(['grillades', 'bieres']);
    expect(JSON.stringify(m)).not.toContain('base64');
    const ph = await get('/api/qr/photo/poulet');
    expect(ph.headers['content-type']).toBe('image/jpeg');
    expect(ph.body).toBe('jpeg!');
  });

  it('refuses a supplement taken off sale, and an item not ready yet until its time', async () => {
    const at = Date.now();
    const mark = async (vals: Record<string, unknown>) => {
      const s = await state(app, manager);
      const r = await post(app, manager, cs(vals, Object.fromEntries(Object.keys(vals).map(key => [key, s.revs[key] ?? null]))));
      expect(r.statusCode, r.body).toBe(200);
    };
    await mark({ 'soldout:opt~attieke': { out: true, at, by: 'Ama', station: 'cuisine', name: 'Attiéké', opt: true } });
    let r = await send('/api/qr/order', { t: 'E1', k, lines: [pouletEntier] });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toContain('Attiéké est épuisé');
    expect((await get('/api/qr/menu?t=E1&k=' + k)).json().soldout).toEqual(['opt~attieke']);
    // « pas encore prêt »: refused before its time, sold again after it, with nothing to do
    await mark({ 'soldout:opt~attieke': { out: true, at, by: 'Ama', station: 'cuisine', name: 'Attiéké', opt: true, until: at + 600000 } });
    r = await send('/api/qr/order', { t: 'E1', k, lines: [pouletEntier] });
    expect(r.json().error).toContain('pas encore prêt');
    expect((await get('/api/qr/menu?t=E1&k=' + k)).json().soon).toEqual({ 'opt~attieke': at + 600000 });
    await mark({ 'soldout:opt~attieke': { out: true, at, by: 'Ama', station: 'cuisine', name: 'Attiéké', opt: true, until: at - 1000 } });
    r = await send('/api/qr/order', { t: 'E1', k, lines: [pouletEntier] });
    expect(r.statusCode, r.body).toBe(200);
    expect((await get('/api/qr/menu?t=E1&k=' + k)).json().soldout).toEqual([]);
  });

  it('prices each line from the choices, never from what the phone sends', () => {
    const it = TEST_CARTE.items[0] as any;
    expect(priced(it, { 0: [1], 1: [0], 2: [0, 1] })).toEqual({ unit: 8800, detail: 'Entier · Attiéké · + Alloco · + Œuf', variant: 'Entier' });
    expect(() => priced(it, { 0: [1] })).toThrow('Choisissez : accompagnement');
    expect(() => priced(it, { 0: [0, 1], 1: [0] })).toThrow('Un seul choix');
    expect(() => priced(it, { 0: [7], 1: [0] })).toThrow('Choix invalide');
  });

  it('an order reaches the waiters, who confirm it; the customer follows its steps', async () => {
    const r = await send('/api/qr/order', { t: 'E1', k, name: 'Afi', lines: [pouletEntier, { id: 'pils', qty: 2, sel: { 0: [0] }, unit: 1 }] });
    expect(r.statusCode, r.body).toBe(200);
    const id = r.json().id;
    let s = await state(app, waiter);
    const a = s.data.inbox.find((x: any) => x.id === id);
    expect(a).toMatchObject({ kind: 'qr', table: 'E1', status: 'new', name: 'Afi' });
    expect(a.lines).toEqual([
      { id: 'poulet', name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké · + Œuf', variant: 'Entier', note: 'bien cuit', dest: 'cuisine' },
      { id: 'pils', name: 'Pils', qty: 2, unit: 1000, detail: 'Grand 65 cl', variant: 'Grand 65 cl', note: '', dest: 'bar' },
    ]);
    expect((await get(`/api/qr/status?t=E1&k=${k}&ids=${id}`)).json().orders[0]).toMatchObject({ id, status: 'new' });
    // the waiter takes the table and sends the first line only (the second is left out)
    const now = Date.now();
    const lines = [{ uid: id + '-0', id: 'poulet', name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké · + Œuf', variant: 'Entier', note: 'bien cuit', dest: 'cuisine', status: 'sent', round: 'r1', sentAt: now, qr: id }];
    const ok = await post(app, waiter, cs({ 'order:E1': { w: 'kossi', g: 2, at: now, ready: false, bill: null, lines }, ['alert:' + id]: { ...a, status: 'confirmed', by: 'Kossi T.', skip: [1] } }, { 'order:E1': null, ['alert:' + id]: s.revs['alert:' + id] }));
    expect(ok.statusCode, ok.body).toBe(200);
    const st = (await get(`/api/qr/status?t=E1&k=${k}&ids=${id}`)).json();
    expect(st).toMatchObject({ waiter: 'Kossi T.', open: true, orders: [{ id, status: 'confirmed', by: 'Kossi T.', skip: [1], lines: [{ status: 'sent', unavail: false }, null] }] });
    // another table's link cannot read this order
    expect((await get(`/api/qr/status?t=E2&k=${await tableKey('E2')}&ids=${id}`)).json().orders).toEqual([]);
    s = await state(app, waiter);
    expect(s.data.orders.E1.lines[0].qr).toBe(id);
  });

  it('refuses what is not on sale, sold out, empty, or too much', async () => {
    const s = await state(app, manager);
    await post(app, manager, cs({ 'soldout:riz': { out: true, at: 1, by: 'Ama', station: 'cuisine', name: 'Riz gras' } }, { 'soldout:riz': null }));
    expect((await send('/api/qr/order', { t: 'E1', k, lines: [{ id: 'riz', qty: 1 }] })).json().error).toBe('Riz gras est épuisé pour ce soir.');
    expect((await send('/api/qr/order', { t: 'E1', k, lines: [{ id: 'caviar', qty: 1 }] })).statusCode).toBe(400);
    expect((await send('/api/qr/order', { t: 'E1', k, lines: [] })).statusCode).toBe(400);
    expect((await send('/api/qr/order', { t: 'E1', k, lines: [{ ...pouletEntier, qty: 0 }] })).statusCode).toBe(400);
    expect((await send('/api/qr/order', { t: 'E1', k: 'x', lines: [pouletEntier] })).statusCode).toBe(404);
    // three orders waiting for the waiter: a fourth waits too
    for (let i = 0; i < 3; i++) expect((await send('/api/qr/order', { t: 'E1', k, lines: [pouletEntier] })).statusCode).toBe(200);
    expect((await send('/api/qr/order', { t: 'E1', k, lines: [pouletEntier] })).statusCode).toBe(429);
    expect(s.revs).toBeTruthy();
  });

  it('calling a waiter or asking for the bill reaches the waiters once until handled', async () => {
    expect((await send('/api/qr/ping', { t: 'E1', k, kind: 'call' })).json()).toMatchObject({ again: false });
    expect((await send('/api/qr/ping', { t: 'E1', k, kind: 'call' })).json()).toMatchObject({ again: true });
    expect((await send('/api/qr/ping', { t: 'E1', k, kind: 'bill' })).json()).toMatchObject({ again: false });
    expect((await send('/api/qr/ping', { t: 'E1', k, kind: 'other' })).statusCode).toBe(400);
    const s = await state(app, waiter);
    expect(s.data.inbox.map((x: any) => [x.kind, x.table, x.status])).toEqual([['call', 'E1', 'new'], ['bill', 'E1', 'new']]);
    const log = await pool.query(`SELECT text FROM activity_log WHERE kind = 'qr' ORDER BY id`);
    expect(log.rows.map(r => r.text)).toEqual(['Serveur appelé depuis le QR · Table E1', 'Addition demandée depuis le QR · Table E1']);
  });

  it('handled alerts older than 6 hours leave with the next one', async () => {
    const old = Date.now() - 7 * 3600000;
    await post(app, waiter, cs({ 'alert:c1': { id: 'c1', kind: 'call', table: 'E1', at: old, status: 'done', lines: [] }, 'alert:c2': { id: 'c2', kind: 'call', table: 'E2', at: old, status: 'new', lines: [] } }, { 'alert:c1': null, 'alert:c2': null }));
    await send('/api/qr/ping', { t: 'E1', k, kind: 'bill' });
    const ids = (await state(app, waiter)).data.inbox.map((x: any) => x.id);
    expect(ids).not.toContain('c1');
    expect(ids).toContain('c2');
  });
});
