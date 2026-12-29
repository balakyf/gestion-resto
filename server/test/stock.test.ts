import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { recipeOf } from '../src/stock.js';
import { syncStockOut } from '../src/stockout.js';
import { checkLines } from '../src/qr.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS, TEST_CARTE } from './helpers.js';

describe('stock', () => {
  let app: FastifyInstance, manager: string, keeper: string, kitchen: string, bar: string, cashier: string, waiter: string;
  const call = (cookie: string, url: string, payload?: unknown) =>
    app.inject({ method: payload === undefined ? 'GET' : 'POST', url, headers: { cookie }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const stock = async () => (await call(manager, '/api/stock')).json();
  const art = async (id: string) => (await stock()).arts.find((a: any) => a.id === id);
  const mkArt = async (b: Record<string, unknown>, who = manager) => {
    const r = await call(who, '/api/stock/articles', { cat: 'bieres', unit: 'btl', cost: 650, min: { mag: 24, bar: 12, cui: 0 }, track: 'v', ...b });
    expect(r.statusCode, r.body).toBe(200);
    return r.json().id as string;
  };
  /** puts recipes on the test menu: Pils by size, poulet by portion, riz from rice counted at inventory */
  const setRecipes = async (rec: Record<string, unknown>) => {
    const s = await state(app, manager);
    const carte = JSON.parse(JSON.stringify(TEST_CARTE));
    for (const it of carte.items) if (rec[it.id]) it.recipe = rec[it.id];
    const r = await post(app, manager, cs({ carte }, { carte: s.revs.carte }));
    expect(r.statusCode, r.body).toBe(200);
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('kodjo', ['stock']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('edem', ['bar']);
    await mkStaff('akossiwa', ['caisse']);
    await mkStaff('kossi', ['tablette']);
    manager = await login(app, 'selom'); keeper = await login(app, 'kodjo'); kitchen = await login(app, 'ama');
    bar = await login(app, 'edem'); cashier = await login(app, 'akossiwa'); waiter = await login(app, 'kossi');
  });
  afterAll(async () => { await pool.end(); });

  it('only the back-office and the storekeeper see the stock', async () => {
    expect((await call(manager, '/api/stock')).statusCode).toBe(200);
    expect((await call(keeper, '/api/stock')).statusCode).toBe(200);
    for (const who of [kitchen, bar, cashier, waiter]) expect((await call(who, '/api/stock')).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: '/api/stock' })).statusCode).toBe(401);
  });

  it('creates an article with its starting stock written as movements', async () => {
    const id = await mkArt({ name: 'Pils 65 cl', buy: { unit: 'casier', n: 12 }, init: { mag: 120, bar: 30 } });
    const a = await art(id);
    expect(a).toMatchObject({ name: 'Pils 65 cl', qty: { mag: 120, bar: 30, cui: 0 }, buy: { unit: 'casier', n: 12 }, active: true });
    const mv = (await call(manager, '/api/stock/moves?art=' + id)).json().moves;
    expect(mv.map((m: any) => [m.type, m.loc, m.qty])).toEqual([['ouverture', 'bar', 30], ['ouverture', 'mag', 120]]);
  });

  describe('a drink at 0 in the store and at the bar', () => {
    const pils = (o: Record<string, unknown> = {}) => line({ uid: 'p1', id: 'pils', name: 'Pils', dest: 'bar', detail: 'Grand 65 cl', variant: 'Grand 65 cl', unit: 1000, ...o });
    const menu = async () => { await syncStockOut(); return (await state(app, waiter)).data.menu; };
    const send = (who: string, tid: string, l = pils()) => post(app, who, cs({ ['order:' + tid]: order([l]) }, { ['order:' + tid]: null }));

    it('leaves the menu, cannot be sent by a waiter, and comes back with the stock', async () => {
      const id = await mkArt({ name: 'Pils 65 cl', init: { mag: 1 } });
      await setRecipes({ pils: { base: [[id, 1]] }, poulet: { base: [[id, 1]] } });
      expect(await menu()).toEqual({});
      expect((await send(waiter, 'E1')).statusCode).toBe(200);
      await call(manager, '/api/stock/moves', { dir: 'out', why: 'casse', loc: 'mag', art: id, qty: 1 });
      // the drink only: a dish is not stopped by its ingredients
      const m = await menu();
      expect(Object.keys(m)).toEqual(['pils']);
      expect(m.pils).toMatchObject({ out: true, stock: true, name: 'Pils', station: 'bar' });
      const no = await send(waiter, 'E2');
      expect(no.statusCode).toBe(400);
      expect(no.json().error).toContain('Pils épuisé');
      expect((await send(waiter, 'E3', line())).statusCode).toBe(200);
      expect((await send(cashier, 'A-001')).statusCode).toBe(200);
      // what was sent before it ran out is still served
      const s = await state(app, waiter), o = s.data.orders.E1;
      expect((await post(app, bar, cs({ 'order:E1': { ...o, lines: [{ ...o.lines[0], status: 'prep' }] } }, { 'order:E1': s.revs['order:E1'] }))).statusCode).toBe(200);
      await call(manager, '/api/stock/moves', { dir: 'in', why: 'reception', loc: 'mag', art: id, qty: 12 });
      expect(await menu()).toEqual({});
      expect((await send(waiter, 'E2')).statusCode).toBe(200);
    });

    it('stays off sale until stock comes in, whoever taps', async () => {
      const id = await mkArt({ name: 'Pils 65 cl' });
      await setRecipes({ pils: { base: [[id, 1]] } });
      await menu();
      let s = await state(app, bar);
      const r = await post(app, bar, cs({}, { 'soldout:pils': s.revs['soldout:pils'] }, { del: ['soldout:pils'] }));
      expect(r.statusCode).toBe(400);
      expect(r.json().error).toContain('stock à 0');
      const again = { out: true, at: 1, by: 'Edem', station: 'bar', name: 'Pils' };
      expect((await post(app, bar, cs({ 'soldout:pils': again }, { 'soldout:pils': s.revs['soldout:pils'] }))).statusCode).toBe(200);
      s = await state(app, bar);
      expect(s.data.menu.pils.stock).toBe(true);
    });

    it('stops an order beyond what is left, counting what other tables already ordered', async () => {
      const id = await mkArt({ name: 'Pils 65 cl', init: { mag: 1, bar: 4 } });
      await setRecipes({ pils: { base: [[id, 1]] } });
      const left = async () => (await call(waiter, '/api/stock/left')).json().left['pils|Grand 65 cl'];
      const ask = (who: string, tid: string, ...q: number[]) => post(app, who, cs({ ['order:' + tid]: order(q.map((qty, i) => pils({ uid: tid + i, qty }))) }, { ['order:' + tid]: null }));
      expect(await left()).toBe(5);
      const no = await ask(waiter, 'E1', 3, 3);
      expect(no.statusCode).toBe(400);
      expect(no.json().error).toContain('Pils : il en reste 5');
      // a customer's basket too
      await expect(checkLines([{ id: 'pils', qty: 6, sel: { 0: 0 } }])).rejects.toThrow('Pils : il en reste 5');
      expect(await checkLines([{ id: 'pils', qty: 5, sel: { 0: 0 } }])).toHaveLength(1);
      expect((await ask(waiter, 'E1', 3)).statusCode).toBe(200);
      expect(await left()).toBe(2);
      // the last two asked for by two tables at the same time: one gets them
      const both = await Promise.all([ask(waiter, 'E2', 2), ask(waiter, 'E3', 2)]);
      expect(both.map(r => r.statusCode).sort()).toEqual([200, 400]);
      expect(both.find(r => r.statusCode === 400)!.json().error).toContain('il n’en reste plus');
      // served: the bottles leave the stock and are not counted twice
      const s = await state(app, bar), o = s.data.orders.E1;
      expect((await post(app, bar, cs({ 'order:E1': { ...o, lines: [{ ...o.lines[0], status: 'ready' }] } }, { 'order:E1': s.revs['order:E1'] }))).statusCode).toBe(200);
      expect((await art(id)).qty).toMatchObject({ mag: 1, bar: 1 });
      expect(await left()).toBe(0);
      // the till sees the bottles; a draft is not an order yet
      expect((await ask(cashier, 'A-001', 1)).statusCode).toBe(200);
      expect((await post(app, waiter, cs({ 'order:E4': order([pils({ status: 'draft', qty: 9 })]) }, { 'order:E4': null }))).statusCode).toBe(200);
    });

    it('a mark made by hand stays when stock comes in', async () => {
      const id = await mkArt({ name: 'Pils 65 cl', init: { bar: 5 } });
      await setRecipes({ pils: { base: [[id, 1]] } });
      await post(app, bar, cs({ 'soldout:pils': { out: true, at: 1, by: 'Edem', station: 'bar', name: 'Pils', stock: true } }, { 'soldout:pils': null }));
      expect((await menu()).pils).toEqual({ out: true, at: 1, by: 'Edem', station: 'bar', name: 'Pils' });
    });

    it('counts bottles at the bar when the store is below 0, bottles on their way, and any size left', async () => {
      const [big, small] = [await mkArt({ name: 'Pils 65 cl', init: { bar: 3 } }), await mkArt({ name: 'Pils 33 cl', init: { mag: 4 } })];
      await pool.query('UPDATE stock_articles SET qty_mag = -12 WHERE id = $1', [big]);
      await setRecipes({ pils: { base: [[big, 1]], v: { 'Petit 33 cl': [[small, 1]] } } });
      expect(await menu()).toEqual({});
      await pool.query('UPDATE stock_articles SET qty_bar = 0 WHERE id = $1', [big]);
      expect(await menu()).toEqual({});
      await call(keeper, '/api/stock/transfers', { to: 'bar', lines: [{ art: small, qty: 4 }] });
      await call(keeper, '/api/stock/transfers/TR-001/send', {});
      expect(await menu()).toEqual({});
      await call(keeper, '/api/stock/transfers/TR-001/receive', { recv: { [small]: 0 } });
      expect(Object.keys(await menu())).toEqual(['pils']);
    });
  });

  it('refuses an article without a name, a duplicate name, or a glass measure on a sack', async () => {
    await mkArt({ name: 'Pils 65 cl' });
    expect((await call(manager, '/api/stock/articles', { name: '', cat: 'bieres', unit: 'btl', cost: 1 })).json().error).toBe('Indiquez le nom de l’article.');
    expect((await call(manager, '/api/stock/articles', { name: 'pils 65 CL', cat: 'bieres', unit: 'btl', cost: 1 })).json().error).toBe('Un article porte déjà ce nom.');
    expect((await call(manager, '/api/stock/articles', { name: 'Riz', cat: 'epicerie', unit: 'sac', cost: 1, use: { unit: 'cl', n: 70 } })).statusCode).toBe(400);
  });

  it('records receptions; only someone allowed to adjust the stock declares a loss', async () => {
    const id = await mkArt({ name: 'Flag 65 cl', init: { mag: 10 } });
    expect((await call(keeper, '/api/stock/moves', { dir: 'in', why: 'reception', loc: 'mag', art: id, qty: 24, note: 'BL 4471' })).statusCode).toBe(200);
    expect((await call(keeper, '/api/stock/moves', { dir: 'out', why: 'casse', loc: 'mag', art: id, qty: 1 })).statusCode).toBe(403);
    expect((await call(manager, '/api/stock/moves', { dir: 'out', why: 'casse', loc: 'mag', art: id, qty: 2 })).statusCode).toBe(200);
    expect((await call(manager, '/api/stock/moves', { dir: 'out', why: 'vol', loc: 'mag', art: id, qty: 2 })).statusCode).toBe(400);
    expect((await call(manager, '/api/stock/moves', { dir: 'in', why: 'reception', loc: 'mag', art: id, qty: -3 })).statusCode).toBe(400);
    expect((await art(id)).qty.mag).toBe(32);
    const mv = (await call(manager, '/api/stock/moves?group=loss')).json().moves;
    expect(mv).toHaveLength(1);
    expect(mv[0]).toMatchObject({ type: 'casse', qty: -2, cost: 650, by: 'Selom T.' });
  });

  it('a transfer leaves the store when sent and reaches the bar when received, gaps written as movements', async () => {
    const pils = await mkArt({ name: 'Pils 65 cl', init: { mag: 48 } });
    const coca = await mkArt({ name: 'Coca 33 cl', cat: 'sucreries', cost: 350, init: { mag: 10 } });
    const r = await call(keeper, '/api/stock/transfers', { to: 'bar', lines: [{ art: pils, qty: 24 }, { art: coca, qty: 12 }] });
    expect(r.json().id).toBe('TR-001');
    expect((await call(keeper, '/api/stock/transfers/TR-001/receive', {})).statusCode).toBe(409);
    expect((await call(keeper, '/api/stock/transfers/TR-001/send', { sent: { [coca]: 10 } })).statusCode).toBe(200);
    expect((await call(keeper, '/api/stock/transfers/TR-001/send', {})).statusCode).toBe(409);
    expect((await art(pils)).qty).toMatchObject({ mag: 24, bar: 0 });
    expect((await call(keeper, '/api/stock/transfers/TR-001/receive', { recv: { [pils]: 25 } })).statusCode).toBe(400);
    expect((await call(keeper, '/api/stock/transfers/TR-001/receive', { recv: { [pils]: 23 } })).json().gaps).toBe(1);
    expect((await art(pils)).qty).toMatchObject({ mag: 24, bar: 23 });
    expect((await art(coca)).qty).toMatchObject({ mag: 0, bar: 10 });
    const t = (await stock()).transfers[0];
    expect(t).toMatchObject({ id: 'TR-001', status: 'received', recvBy: 'Kodjo T.' });
    expect(t.lines[0]).toMatchObject({ ask: 24, sent: 24, recv: 23 });
    const gap = (await call(manager, '/api/stock/moves?group=tr&loc=bar')).json().moves.find((m: any) => m.type === 'ecart');
    expect(gap).toMatchObject({ art: pils, qty: -1 });
  });

  it('a transfer locks its articles in the order sales use, whatever order its lines are in', async () => {
    const [lo, hi] = [await mkArt({ name: 'Pils 65 cl', init: { mag: 48 } }), await mkArt({ name: 'Coca 33 cl', init: { mag: 48 } })].sort();
    expect((await call(keeper, '/api/stock/transfers', { to: 'bar', lines: [{ art: hi, qty: 6 }, { art: lo, qty: 6 }] })).statusCode).toBe(200);
    // a sale in progress holds the first article and is about to take the second
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT 1 FROM stock_articles WHERE id = $1 FOR UPDATE', [lo]);
      const send = call(keeper, '/api/stock/transfers/TR-001/send', {});
      // wait until PostgreSQL shows the transfer waiting on the first article
      const until = Date.now() + 5000;
      for (;;) {
        const w = await pool.query(`SELECT 1 FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
          WHERE NOT l.granted AND l.locktype = 'transactionid' AND a.datname = current_database() AND a.pid <> $1`, [(c as any).processID]);
        if (w.rows[0]) break;
        if (Date.now() > until) throw new Error('the transfer never waited on the first article');
        await new Promise(r => setTimeout(r, 20));
      }
      // the transfer waits on the first article without holding the second, so the sale goes on
      await c.query("SET LOCAL lock_timeout = '3s'");
      await c.query('SELECT 1 FROM stock_articles WHERE id = $1 FOR UPDATE', [hi]);
      await c.query('COMMIT');
      expect((await send).statusCode).toBe(200);
    } finally { c.release(); }
    expect((await art(hi)).qty.mag).toBe(42);
  });

  it('a retry with the same request id is recorded once', async () => {
    const id = await mkArt({ name: 'Flag 65 cl' });
    const rec = () => app.inject({ method: 'POST', url: '/api/stock/moves', headers: { cookie: keeper, 'x-request-id': 'rq-1' }, payload: { dir: 'in', why: 'reception', loc: 'mag', art: id, qty: 24 } });
    expect((await rec()).statusCode).toBe(200);
    expect((await rec()).statusCode).toBe(200);
    expect((await art(id)).qty.mag).toBe(24);
    // stock access taken away before the retry: the retry still learns the first write was recorded
    await pool.query(`UPDATE staff SET record = jsonb_set(record, '{access}', '[]'::jsonb) WHERE id = 'kodjo'`);
    expect((await rec()).statusCode).toBe(200);
    const fresh = await app.inject({ method: 'POST', url: '/api/stock/moves', headers: { cookie: keeper, 'x-request-id': 'rq-2' }, payload: { dir: 'in', why: 'reception', loc: 'mag', art: id, qty: 24 } });
    expect(fresh.statusCode).toBe(403);
    expect((await art(id)).qty.mag).toBe(24);
  });

  it('a transfer not yet sent can be cancelled', async () => {
    const pils = await mkArt({ name: 'Pils 65 cl', init: { mag: 48 } });
    await call(keeper, '/api/stock/transfers', { to: 'cui', lines: [{ art: pils, qty: 2 }] });
    expect((await call(keeper, '/api/stock/transfers/TR-001/cancel', {})).statusCode).toBe(200);
    expect((await stock()).transfers).toHaveLength(0);
  });

  it('the kitchen and bar screens read only their own place and ask the store for what runs low, once at a time', async () => {
    const pils = await mkArt({ name: 'Pils 65 cl', buy: { unit: 'casier', n: 12 }, init: { mag: 48, bar: 5 } });
    await mkArt({ name: 'Coca 33 cl', cat: 'sucreries', cost: 350, init: { mag: 10, bar: 20 } });
    const poulet = await mkArt({ name: 'Poulet', cat: 'viandes', unit: 'pièce', cost: 3000, min: { mag: 5, bar: 0, cui: 4 }, init: { mag: 10, cui: 1 } });
    // each screen reads its own place: the bar its bar stock, the kitchen its kitchen stock
    const b = (await call(bar, '/api/stock/station?loc=bar')).json();
    expect(b.arts.find((a: any) => a.id === pils)).toMatchObject({ qty: 5, min: 12 });
    expect((await call(bar, '/api/stock/station?loc=cui')).statusCode).toBe(403);
    expect((await call(waiter, '/api/stock/station?loc=bar')).statusCode).toBe(403);
    expect((await call(kitchen, '/api/stock/station?loc=cui')).json().arts.find((a: any) => a.id === poulet)).toMatchObject({ qty: 1, min: 4 });
    // the bar asks: Pils is under its minimum (5 < 12), Coca is not; Pils comes by the crate
    const r = await call(bar, '/api/stock/station/request', { loc: 'bar' });
    expect(r.json()).toMatchObject({ id: 'TR-001', already: false, n: 1 });
    const t = (await stock()).transfers[0];
    expect(t).toMatchObject({ status: 'requested', to: 'bar', by: 'Edem T.', lines: [{ art: pils, ask: 24 }] });
    // asked again before the store sends it: the same request
    expect((await call(bar, '/api/stock/station/request', { loc: 'bar' })).json()).toMatchObject({ id: 'TR-001', already: true });
    expect((await call(bar, '/api/stock/station')).json().transfers).toBeUndefined();
    expect((await call(bar, '/api/stock/station?loc=bar')).json().transfers.map((x: any) => x.id)).toEqual(['TR-001']);
    // the kitchen asks for its own: 2 × 4 − 1 = 7 pièces
    expect((await call(kitchen, '/api/stock/station/request', { loc: 'cui' })).json()).toMatchObject({ id: 'TR-002', n: 1 });
    expect((await stock()).transfers.find((x: any) => x.id === 'TR-002').lines).toEqual([{ art: poulet, ask: 7 }]);
    expect((await call(kitchen, '/api/stock/station/request', { loc: 'bar' })).statusCode).toBe(403);
  });

  it('a station with nothing under its minimum has nothing to ask for', async () => {
    await mkArt({ name: 'Pils 65 cl', init: { mag: 48, bar: 30 } });
    const r = await call(bar, '/api/stock/station/request', { loc: 'bar' });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toContain('Aucun article');
  });

  it('an inventory writes each gap as a movement and keeps its value', async () => {
    const pils = await mkArt({ name: 'Pils 65 cl', init: { bar: 30 } });
    const jw = await mkArt({ name: 'Johnnie Walker 70 cl', cat: 'spiritueux', cost: 28000, use: { unit: 'cl', n: 70 }, init: { bar: 2 } });
    expect((await call(keeper, '/api/stock/counts', { loc: 'bar', counted: { [pils]: 28 } })).statusCode).toBe(403);
    const r = await call(manager, '/api/stock/counts', { loc: 'bar', counted: { [pils]: 28, [jw]: 2.5 } });
    expect(r.json()).toMatchObject({ id: 'INV-1', gaps: 2, value: -2 * 650 + 14000 });
    expect((await art(pils)).qty.bar).toBe(28);
    expect((await art(jw)).qty.bar).toBe(2.5);
    expect((await stock()).counts[0]).toMatchObject({ id: 'INV-1', loc: 'bar', n: 2, gaps: 2, who: 'Selom T.' });
  });

  it('reads the recipe of the chosen size, or the base recipe', () => {
    const it = { recipe: { base: [['a', 1]], v: { 'Grand 65 cl': [['g', 1]], Demi: [['p', 0.5]] } } } as any;
    expect(recipeOf(it, 'Grand 65 cl')).toEqual([['g', 1]]);
    expect(recipeOf(it, 'Demi · Attiéké · + Œuf')).toEqual([['p', 0.5]]);
    expect(recipeOf(it, 'Moyen 50 cl')).toEqual([['a', 1]]);
    expect(recipeOf({ recipe: null } as any, 'x')).toEqual([]);
    // a choice label may itself contain the separator
    const two = { groups: [{ variant: true, choices: [['Grand · 50 cl', 1500], ['Grand', 1000]] }, { choices: [['Glacé', 0]] }], recipe: { base: [], v: { 'Grand · 50 cl': [['g', 1]], Grand: [['x', 1]] } } } as any;
    expect(recipeOf(two, 'Grand · 50 cl · Glacé', undefined, 1500)).toEqual([['g', 1]]);
    expect(recipeOf(two, 'Grand · Glacé', undefined, 1000)).toEqual([['x', 1]]);
    // spacing typed around the separator in the label does not matter
    expect(recipeOf({ recipe: { base: [['b', 1]], v: { 'Grand ·  50 cl': [['g', 1]] } } } as any, 'Grand · 50 cl')).toEqual([['g', 1]]);
    expect(recipeOf({ recipe: { base: [['b', 1]], v: { 'Grand · 50 cl': [['g', 1]] } } } as any, 'Grand ·  50 cl', 'Grand ·  50 cl')).toEqual([['g', 1]]);
  });

  it('a line that names its size takes that recipe, even when the detail reads like another size', () => {
    // sizes « Grand » and « Grand · 50 cl », and a separate « 50 cl » option: both sales read « Grand · 50 cl »
    const it = { recipe: { base: [['b', 1]], v: { 'Grand · 50 cl': [['g50', 1]], Grand: [['g', 1]] } } } as any;
    expect(recipeOf(it, 'Grand · 50 cl', 'Grand')).toEqual([['g', 1]]);
    expect(recipeOf(it, 'Grand · 50 cl', 'Grand · 50 cl')).toEqual([['g50', 1]]);
    // a size with no recipe of its own takes the base recipe, not a lookalike
    expect(recipeOf(it, 'Grand · 50 cl', 'Moyen')).toEqual([['b', 1]]);
  });

  it('a line sent before sizes were kept: the price tells the sizes apart, else only the base recipe is taken', () => {
    const it = { groups: [{ variant: true, choices: [['Grand · 50 cl', 1500], ['Grand', 1000]] }, { choices: [['50 cl', 300]] }],
      recipe: { base: [['b', 1]], v: { 'Grand · 50 cl': [['g50', 1]], Grand: [['g', 1]] } } } as any;
    expect(recipeOf(it, 'Grand · 50 cl', undefined, 1300)).toEqual([['g', 1]]);
    expect(recipeOf(it, 'Grand · 50 cl', undefined, 1500)).toEqual([['g50', 1]]);
    // same price both ways: nothing tells which size was sold
    const tie = { ...it, groups: [it.groups[0], { choices: [['50 cl', 500]] }] };
    expect(recipeOf(tie, 'Grand · 50 cl', undefined, 1500)).toEqual([['b', 1]]);
    // a size without a recipe of its own still counts as a way to read the line
    const bare = { ...tie, recipe: { base: [['b', 1]], v: { 'Grand · 50 cl': [['g50', 1]] } } };
    expect(recipeOf(bare, 'Grand · 50 cl', undefined, 1500)).toEqual([['b', 1]]);
    expect(recipeOf(bare, 'Grand', undefined, 1000)).toEqual([['b', 1]]);
  });

  describe('sales', () => {
    let pils65: string, pils33: string, poulet: string, riz: string;
    const edit = async (who: string, tid: string, fn: (o: any) => void) => {
      const s = await state(app, who);
      const o = JSON.parse(JSON.stringify(s.data.orders[tid]));
      fn(o);
      return post(app, who, cs({ ['order:' + tid]: o }, { ['order:' + tid]: s.revs['order:' + tid] }));
    };
    beforeEach(async () => {
      pils65 = await mkArt({ name: 'Pils 65 cl', init: { bar: 30 } });
      pils33 = await mkArt({ name: 'Pils 33 cl', init: { bar: 30 } });
      poulet = await mkArt({ name: 'Poulet', cat: 'viandes', unit: 'pièce', cost: 3500, init: { cui: 10 } });
      riz = await mkArt({ name: 'Riz parfumé', cat: 'epicerie', unit: 'kg', cost: 700, track: 'i', init: { cui: 20 } });
      await setRecipes({
        pils: { base: [], v: { 'Grand 65 cl': [[pils65, 1]], 'Petit 33 cl': [[pils33, 1]] } },
        poulet: { base: [], v: { Demi: [[poulet, 0.5]], Entier: [[poulet, 1]] } },
        riz: { base: [[riz, 0.2], [poulet, 0.25]] },
      });
      const r = await post(app, waiter, cs({ 'order:E1': order([
        line({ uid: 'p1', qty: 2 }),
        line({ uid: 'b1', id: 'pils', name: 'Pils', qty: 3, detail: 'Grand 65 cl', unit: 1000, dest: 'bar' }),
        line({ uid: 'b2', id: 'pils', name: 'Pils', qty: 1, detail: 'Petit 33 cl', unit: 600, dest: 'bar' }),
        line({ uid: 'r1', id: 'riz', name: 'Riz gras', qty: 1, unit: 3000 }),
      ], { bill: { mode: 'print', at: 1 } }) }, { 'order:E1': null }));
      expect(r.statusCode, r.body).toBe(200);
    });

    it('the bar takes its drinks out of the bar stock when it marks them ready, once', async () => {
      expect((await edit(bar, 'E1', o => { for (const l of o.lines) if (l.dest === 'bar') l.status = 'ready'; })).statusCode).toBe(200);
      expect((await art(pils65)).qty.bar).toBe(27);
      expect((await art(pils33)).qty.bar).toBe(29);
      expect((await art(poulet)).qty.cui).toBe(10);
      // served after ready, then a cancellation asked and refused: nothing more leaves
      await edit(waiter, 'E1', o => { for (const l of o.lines) if (l.dest === 'bar') l.status = 'served'; });
      await edit(manager, 'E1', o => { o.lines[1].status = 'cancelReq'; o.lines[1].prev = 'served'; });
      await edit(manager, 'E1', o => { o.lines[1].status = 'served'; });
      expect((await art(pils65)).qty.bar).toBe(27);
      const mv = (await call(manager, '/api/stock/moves?group=vente')).json().moves;
      expect(mv.map((m: any) => [m.art, m.loc, m.qty, m.ref, m.by])).toEqual(expect.arrayContaining([[pils65, 'bar', -3, 'Table E1', 'Edem T.'], [pils33, 'bar', -1, 'Table E1', 'Edem T.']]));
    });

    it('the size kept on the line picks the recipe; it cannot change once sent', async () => {
      const r = await edit(waiter, 'E1', o => { o.lines.push(line({ uid: 'b3', id: 'pils', name: 'Pils', qty: 2, detail: 'Grand 65 cl', variant: 'Petit 33 cl', unit: 600, dest: 'bar' })); });
      expect(r.statusCode, r.body).toBe(200);
      expect((await edit(waiter, 'E1', o => { o.lines[4].variant = 'Grand 65 cl'; })).statusCode).toBe(403);
      expect((await edit(waiter, 'E1', o => { o.lines.push(line({ uid: 'b4', id: 'pils', name: 'Pils', qty: 1, variant: 7, unit: 600, dest: 'bar' })); })).statusCode).toBe(400);
      await edit(bar, 'E1', o => { o.lines[4].status = 'ready'; });
      expect((await art(pils33)).qty.bar).toBe(28);
      expect((await art(pils65)).qty.bar).toBe(30);
    });

    it('the kitchen takes the recipe at « Prêt »; articles counted at inventory are left alone', async () => {
      await edit(kitchen, 'E1', o => { for (const l of o.lines) if (l.dest === 'cuisine') l.status = 'ready'; });
      expect((await art(poulet)).qty.cui).toBe(10 - 2 - 0.25);
      expect((await art(riz)).qty.cui).toBe(20);
    });

    it('a line cancelled before it was ready takes nothing', async () => {
      await edit(manager, 'E1', o => { o.lines[0].status = 'cancelled'; });
      await edit(kitchen, 'E1', o => { for (const l of o.lines) if (l.dest === 'cuisine' && l.status !== 'cancelled') l.status = 'ready'; });
      expect((await art(poulet)).qty.cui).toBe(9.75);
    });

    it('at payment, lines nobody marked ready are taken; lines already taken are not taken again', async () => {
      await edit(bar, 'E1', o => { for (const l of o.lines) if (l.dest === 'bar') l.status = 'ready'; });
      expect((await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }))).statusCode).toBe(200);
      const s = await state(app, cashier);
      const b = { id: 'E1-pay', src: 'E1', w: 'kossi', status: 'paid', recv: 100000, doc: 'ticket', lines: [] };
      const r = await post(app, cashier, cs({ 'paid:E1-pay': b }, { 'paid:E1-pay': null, 'order:E1': s.revs['order:E1'] }, { del: ['order:E1'] }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await art(pils65)).qty.bar).toBe(27);
      expect((await art(poulet)).qty.cui).toBe(7.75);
      const mv = (await call(manager, '/api/stock/moves?art=' + poulet + '&group=vente')).json().moves;
      expect(mv[0].ref).toMatch(/^Ticket [1-9]\d{5} · Table E1$/);
    });

    it('a cancelled ticket put back to pay keeps its line ids, so nothing leaves twice', async () => {
      expect((await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }))).statusCode).toBe(200);
      let s = await state(app, cashier);
      const b = { id: 'E1-pay', src: 'E1', w: 'kossi', status: 'paid', recv: 100000, doc: 'ticket', lines: [] };
      expect((await post(app, cashier, cs({ 'paid:E1-pay': b }, { 'paid:E1-pay': null, 'order:E1': s.revs['order:E1'] }, { del: ['order:E1'] }))).statusCode).toBe(200);
      expect((await art(poulet)).qty.cui).toBe(7.75);
      s = await state(app, manager);
      const paid = s.data.paid.find((x: any) => x.id === 'E1-pay');
      expect(paid.lines[0].uid).toBe('p1');
      // what the cashier screen sends: the ticket cancelled and its bill back as E1-R1, every line served
      const back = order(paid.lines.map((l: any, i: number) => line({ uid: l.uid || 'E1-R1-' + i, id: l.id, name: l.name, qty: l.qty, detail: l.detail, unit: l.unit, dest: l.dest, status: 'served' })));
      const r = await post(app, manager, cs({ 'paid:E1-pay': { ...paid, status: 'cancelled', cancelReason: 'Erreur' }, 'order:E1-R1': back }, { 'paid:E1-pay': s.revs['paid:E1-pay'], 'order:E1-R1': null }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await art(poulet)).qty.cui).toBe(7.75);
      expect((await art(pils65)).qty.bar).toBe(27);
    });

    it('a line split between two bills leaves the stock once, whether it was ready before or after', async () => {
      await edit(bar, 'E1', o => { o.lines[1].status = 'ready'; });
      expect((await art(pils65)).qty.bar).toBe(27);
      const s = await state(app, waiter);
      const e1 = JSON.parse(JSON.stringify(s.data.orders.E1));
      const [p1, b1] = [e1.lines[0], e1.lines[1]];
      p1.qty = 1; b1.qty = 2;
      const nb = order([{ ...p1, uid: 'p1~x' }, { ...b1, uid: 'b1~x', qty: 1 }]);
      const r = await post(app, waiter, cs({ 'order:E1': e1, 'order:E1-B': nb }, { 'order:E1': s.revs['order:E1'], 'order:E1-B': null }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await art(pils65)).qty.bar).toBe(27);
      await edit(kitchen, 'E1-B', o => { o.lines[0].status = 'ready'; });
      await edit(kitchen, 'E1', o => { o.lines[0].status = 'ready'; });
      expect((await art(poulet)).qty.cui).toBe(8);
      // paying the new bill takes nothing more
      expect((await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }))).statusCode).toBe(200);
      const s2 = await state(app, cashier);
      const pay = await post(app, cashier, cs({ 'paid:B': { id: 'B', src: 'E1-B', w: 'kossi', recv: 100000, doc: 'ticket', lines: [] } }, { 'paid:B': null, 'order:E1-B': s2.revs['order:E1-B'] }, { del: ['order:E1-B'] }));
      expect(pay.statusCode, pay.body).toBe(200);
      expect((await art(pils65)).qty.bar).toBe(27);
      expect((await art(poulet)).qty.cui).toBe(8);
    });

    it('a glass of spirit takes centilitres from the bottle', async () => {
      const jw = await mkArt({ name: 'Johnnie Walker 70 cl', cat: 'spiritueux', cost: 28000, use: { unit: 'cl', n: 70 }, init: { bar: 2 } });
      await setRecipes({ pils: { base: [[jw, 4]] } });
      await edit(bar, 'E1', o => { o.lines[1].status = 'ready'; });
      expect((await art(jw)).qty.bar).toBe(Math.round((2 - 12 / 70) * 1000) / 1000);
    });
  });
});
