import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { payLine } from '../src/team.js';
import { settle } from '../src/suppliers.js';
import { serviceDay, addDays, monday } from '../src/rest.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('team, suppliers and customers', () => {
  let app: FastifyInstance, manager: string, cashier: string, waiter: string, keeper: string;
  const call = (cookie: string, url: string, payload?: unknown, rid?: string) =>
    app.inject({ method: payload === undefined ? 'GET' : 'POST', url, headers: { cookie, ...(rid ? { 'x-request-id': rid } : {}) }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const ok = async (cookie: string, url: string, payload?: unknown) => {
    const r = await call(cookie, url, payload);
    expect(r.statusCode, r.body).toBe(200);
    return r.json();
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', [...ALL_ACCESS, 'stock'], ALL_PERMS);
    await mkStaff('akossiwa', ['caisse']);
    await mkStaff('kossi', ['tablette']);
    await mkStaff('kodjo', ['stock']);
    manager = await login(app, 'selom'); cashier = await login(app, 'akossiwa'); waiter = await login(app, 'kossi'); keeper = await login(app, 'kodjo');
  });
  afterAll(async () => { await pool.end(); });

  // ---------- planning and clock ----------
  it('the manager plans a week, copies it to the next, and only the manager can', async () => {
    const today = await serviceDay();
    const week = monday(today);
    await ok(manager, '/api/team/plan', { staff: 'kossi', day: week, code: 'S' });
    await ok(manager, '/api/team/plan', { staff: 'kossi', day: addDays(week, 1), code: 'S' });
    await ok(manager, '/api/team/plan', { staff: 'kossi', day: addDays(week, 1), code: '' });
    expect((await call(manager, '/api/team/plan', { staff: 'kossi', day: week, code: 'X' })).statusCode).toBe(400);
    expect((await call(waiter, '/api/team/plan', { staff: 'kossi', day: week, code: 'S' })).statusCode).toBe(403);
    let p = await ok(manager, '/api/team/plan?week=' + today);
    expect(p.week).toBe(week);
    expect(p.plan.kossi).toEqual(['S', '', '', '', '', '', '']);
    expect(p.shifts.map((s: any) => s.code)).toEqual(['M', 'C', 'S']);
    await ok(manager, '/api/team/plan/copy', { week: addDays(week, 7) });
    p = await ok(manager, '/api/team/plan?week=' + addDays(week, 7));
    expect(p.plan.kossi).toEqual(['S', '', '', '', '', '', '']);
    await ok(manager, '/api/team/shifts', { code: 'S', label: 'Soir', start: '18:00', end: '02:00' });
    expect((await ok(manager, '/api/team/plan')).shifts.find((s: any) => s.code === 'S').start).toBe('18:00');
  });

  it('clocking in and out takes the right PIN, at the till only, and counts wrong PINs per person', async () => {
    expect((await call(waiter, '/api/team/clock', { staff: 'kossi', pin: '1234' })).statusCode).toBe(403);
    const bad = await call(cashier, '/api/team/clock', { staff: 'kossi', pin: '0000' });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe('Code PIN incorrect');
    const a = await ok(cashier, '/api/team/clock', { staff: 'kossi', pin: '1234' });
    expect(a.action).toBe('in');
    let b = await ok(cashier, '/api/team/board');
    expect(b.staff.find((s: any) => s.id === 'kossi').in).toBe(a.at);
    const out = await ok(cashier, '/api/team/clock', { staff: 'kossi', pin: '1234' });
    expect(out.action).toBe('out');
    b = await ok(cashier, '/api/team/board');
    expect(b.staff.find((s: any) => s.id === 'kossi').in).toBeNull();
    await mkStaff('afi', ['tablette']);
    for (let i = 0; i < 5; i++) await call(cashier, '/api/team/clock', { staff: 'afi', pin: '9999' });
    expect((await call(cashier, '/api/team/clock', { staff: 'afi', pin: '1234' })).statusCode).toBe(429);
    // another person is not locked out
    expect((await call(cashier, '/api/team/clock', { staff: 'kossi', pin: '1234' })).statusCode).toBe(200);
    const day = await ok(manager, '/api/team/clock');
    expect(day.rows.find((r: any) => r.staff === 'kossi').entries).toHaveLength(2);
  });

  it('the manager corrects a forgotten departure; a departure before the arrival is the next morning', async () => {
    const d = '2026-11-20';
    await ok(manager, '/api/team/plan', { staff: 'kossi', day: d, code: 'S' });
    await ok(manager, '/api/team/clock/edit', { staff: 'kossi', day: d, in: '17:10', out: '01:05' });
    const r = await ok(manager, '/api/team/clock?day=' + d);
    const row = r.rows.find((x: any) => x.staff === 'kossi');
    expect(row.start).toBe('17:00');
    expect(new Date(row.plannedAt).toISOString()).toBe('2026-11-20T17:00:00.000Z');
    expect(new Date(row.entries[0].in).toISOString()).toBe('2026-11-20T17:10:00.000Z');
    expect(new Date(row.entries[0].out).toISOString()).toBe('2026-11-21T01:05:00.000Z');
    await ok(manager, '/api/team/clock/edit', { id: row.entries[0].id, staff: 'kossi', day: d, in: '16:55', out: '' });
    const r2 = await ok(manager, '/api/team/clock?day=' + d);
    expect(r2.rows[0].entries[0].out).toBeNull();
    await ok(manager, '/api/team/clock/' + row.entries[0].id + '/delete', {});
    expect((await ok(manager, '/api/team/clock?day=' + d)).rows[0].entries).toHaveLength(0);
  });

  it('a person sees their own coming shifts and hours', async () => {
    const today = await serviceDay();
    await ok(manager, '/api/team/plan', { staff: 'kossi', day: addDays(today, 1), code: 'S' });
    await ok(cashier, '/api/team/clock', { staff: 'kossi', pin: '1234' });
    const me = await ok(waiter, '/api/team/me');
    expect(me.shifts).toEqual([{ day: addDays(today, 1), code: 'S', label: 'Soir', start: '17:00', end: '01:00' }]);
    expect(me.clock).toHaveLength(1);
    expect(me.weekMinutes).toBe(0);
    // a finished shift already entered for next week does not count in this week's hours
    await pool.query(`INSERT INTO team_clock(staff_id, day, in_at, out_at) VALUES ('kossi', $1, now() - interval '9 hours', now() - interval '1 hour')`, [addDays(monday(today), 7)]);
    expect((await ok(waiter, '/api/team/me')).weekMinutes).toBe(0);
  });

  // ---------- payroll ----------
  it('pay: base × worked ÷ planned (26 by default), capped at the base, minus advances, tab and deductions', () => {
    expect(payLine(65000, 26, 25, 0, 0, 0)).toEqual({ gross: 62500, tab: 0, net: 62500 });
    expect(payLine(65000, 0, 26, 15000, 6000, 0)).toEqual({ gross: 65000, tab: 6000, net: 44000 });
    expect(payLine(65000, 20, 25, 0, 0, 0).gross).toBe(65000);
    expect(payLine(50000, 26, 2, 3000, 10000, 0)).toEqual({ gross: 3800, tab: 800, net: 0 });
    // rounding to 100 F never lifts the pay above the base
    expect(payLine(65050, 26, 26, 0, 0, 0).gross).toBe(65050);
  });

  it('advances above the pay are carried to next month, not taken from the other salaries', async () => {
    await pool.query(`UPDATE staff SET record = record || '{"base": 26000}'::jsonb WHERE id IN ('kossi', 'akossiwa')`);
    const m = '2026-09';
    await pool.query(`INSERT INTO team_clock(staff_id, day, in_at, out_at) VALUES ('kossi', '2026-09-01', now(), now())`);
    for (let i = 1; i <= 26; i++) await pool.query(`INSERT INTO team_clock(staff_id, day, in_at, out_at) VALUES ('akossiwa', $1, now(), now())`, ['2026-09-' + String(i).padStart(2, '0')]);
    await ok(manager, '/api/team/advances', { staff: 'kossi', amount: 5000, month: m });
    const done = await ok(manager, '/api/team/pay/close', { month: m, src: 'banque' });
    expect(done).toMatchObject({ total: 26000, carried: 4000 });
    const paid = await ok(manager, '/api/team/pay?month=' + m);
    expect(paid.rows.find((r: any) => r.staff === 'kossi')).toMatchObject({ gross: 1000, adv: 5000, net: 0, carry: 4000 });
    const next = await ok(manager, '/api/team/pay?month=2026-10');
    expect(next.advances).toMatchObject([{ staff: 'kossi', amount: 4000 }]);
    expect(next.rows.find((r: any) => r.staff === 'kossi').adv).toBe(4000);
  });

  it('the payroll counts planned and clocked days, takes advances, and is paid once', async () => {
    await pool.query(`UPDATE staff SET record = record || '{"base": 52000}'::jsonb WHERE id = 'kossi'`);
    const m = '2026-11';
    for (let i = 1; i <= 20; i++) await pool.query(`INSERT INTO team_plan VALUES ('kossi', $1, 'S')`, ['2026-11-' + String(i).padStart(2, '0')]);
    for (let i = 1; i <= 15; i++) await pool.query(`INSERT INTO team_clock(staff_id, day, in_at, out_at) VALUES ('kossi', $1, now(), now())`, ['2026-11-' + String(i).padStart(2, '0')]);
    await ok(manager, '/api/team/advances', { staff: 'kossi', amount: 5000, month: m, note: 'Transport' });
    const adv2 = await ok(manager, '/api/team/advances', { staff: 'kossi', amount: 1000, month: m });
    await ok(manager, '/api/team/advances/' + adv2.id + '/cancel', {});
    let p = await ok(manager, '/api/team/pay?month=' + m);
    let k = p.rows.find((r: any) => r.staff === 'kossi');
    expect(k).toMatchObject({ planned: 20, worked: 15, gross: 39000, adv: 5000, tab: 0, net: 34000 });
    expect(p.rows.some((r: any) => r.staff === 'akossiwa')).toBe(false); // no base salary
    await ok(manager, '/api/team/pay/adjust', { month: m, staff: 'kossi', worked: 16, other: 1000, note: 'Casse' });
    p = await ok(manager, '/api/team/pay?month=' + m);
    k = p.rows.find((r: any) => r.staff === 'kossi');
    expect(k).toMatchObject({ worked: 16, workedFix: true, gross: 41600, other: 1000, net: 35600 });
    expect((await call(waiter, '/api/team/pay?month=' + m)).statusCode).toBe(403);
    const done = await ok(manager, '/api/team/pay/close', { month: m, src: 'banque' });
    expect(done).toMatchObject({ total: 35600, n: 1 });
    expect((await call(manager, '/api/team/pay/close', { month: m, src: 'banque' })).statusCode).toBe(409);
    expect((await call(manager, '/api/team/advances', { staff: 'kossi', amount: 500, month: m })).statusCode).toBe(409);
    p = await ok(manager, '/api/team/pay?month=' + m);
    expect(p.paid).toBe(true);
    expect(p.rows[0]).toMatchObject({ staff: 'kossi', net: 35600, src: 'banque' });
  });

  it('a paid payroll becomes an expense and takes the staff tab, when those modules are installed', async () => {
    await pool.query(`UPDATE staff SET record = record || '{"base": 26000}'::jsonb WHERE id = 'kossi'`);
    // the real tables come from the expenses and tabs migrations once merged: create stand-ins only when missing
    const had = (await pool.query(`SELECT to_regclass('public.expenses') IS NOT NULL AS e, to_regclass('public.tab_entries') IS NOT NULL AS t`)).rows[0];
    await pool.query(`CREATE TABLE IF NOT EXISTS expenses (id text PRIMARY KEY, day date, cat text, label text, amount int, src text, who text, staff_id text, status text, ref text)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS tab_entries (id bigserial PRIMARY KEY, tab_id text NOT NULL, kind text NOT NULL, amount int NOT NULL, payment_id text, shift_id int, method text, ref text, who text, staff_id text, note text, at timestamptz DEFAULT now())`);
    try {
      await pool.query(`INSERT INTO tab_entries(tab_id, kind, amount) VALUES ('staff:kossi', 'charge', 3000), ('staff:kossi', 'payment', 500)`);
      for (let i = 1; i <= 26; i++) await pool.query(`INSERT INTO team_clock(staff_id, day, in_at) VALUES ('kossi', $1, now())`, ['2026-10-' + String(i).padStart(2, '0')]);
      const p = await ok(manager, '/api/team/pay?month=2026-10');
      expect(p.rows[0]).toMatchObject({ gross: 26000, tab: 2500, net: 23500 });
      await ok(manager, '/api/team/pay/close', { month: '2026-10', src: 'caisse' });
      const e = await pool.query(`SELECT cat, amount, src, ref FROM expenses WHERE ref = 'paie:2026-10'`);
      expect(e.rows).toEqual([{ cat: 'salaires', amount: 23500, src: 'caisse', ref: 'paie:2026-10' }]);
      const t = await pool.query(`SELECT kind, amount, method FROM tab_entries WHERE kind = 'deduction' AND tab_id = 'staff:kossi'`);
      expect(t.rows).toEqual([{ kind: 'deduction', amount: 2500, method: 'payroll' }]);
    } finally {
      if (had.e) await pool.query(`DELETE FROM expenses WHERE ref = 'paie:2026-10'`); else await pool.query('DROP TABLE expenses');
      if (had.t) await pool.query(`DELETE FROM tab_entries WHERE tab_id = 'staff:kossi'`); else await pool.query('DROP TABLE tab_entries');
    }
  });

  // ---------- performance ----------
  it('waiter performance: sales, tables, guests, discounts, ready-to-served time and cancellations', async () => {
    const ready = Date.now() - 6 * 60000;
    const l1 = line({ status: 'ready', readyAt: ready }), l2 = line({ status: 'cancelled' });
    await post(app, manager, cs({ 'order:E1': order([l1, l2]) }, { 'order:E1': null }));
    const s = await state(app, manager);
    await post(app, waiter, cs({ 'order:E1': order([{ ...l1, status: 'served' }, l2]) }, { 'order:E1': s.revs['order:E1'] }));
    await new Promise(r => setTimeout(r, 150));
    await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }));
    const s2 = await state(app, manager);
    const b = { id: 'E1-p1', src: 'E1', w: 'kossi', g: 3, status: 'paid', recv: 10000, doc: 'ticket', lines: [] };
    const r = await post(app, cashier, cs({ 'paid:E1-p1': b }, { 'paid:E1-p1': null, 'order:E1': s2.revs['order:E1'] }, { del: ['order:E1'] }));
    expect(r.statusCode, r.body).toBe(200);
    const p = await ok(manager, '/api/team/perf');
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0]).toMatchObject({ staff: 'kossi', ca: 7500, tables: 1, covers: 3, comps: 0, cancels: 1 });
    expect(p.rows[0].serve).toBeGreaterThan(5.5);
    expect(p.rows[0].serve).toBeLessThan(6.5);
  });

  // ---------- suppliers ----------
  const mkArt = async (b: Record<string, unknown>) => (await ok(manager, '/api/stock/articles', { cat: 'bieres', unit: 'btl', cost: 600, min: { mag: 0, bar: 0, cui: 0 }, track: 'v', ...b })).id as string;

  it('settle: payments clear the oldest invoices first', () => {
    const e = (id: string, amount: number, due: string | null, po: string | null = null) => ({ id, at: 0, kind: 'x', amount, po, due, method: null, note: '', who: '' });
    const s = settle([e('1', 1000, '2026-11-01', 'BC-1'), e('2', 2000, '2026-12-10', 'BC-2'), e('3', -1500, null)], '2026-12-04');
    expect(s).toEqual({ balance: 1500, overdue: 0, nextDue: '2026-12-10', byPo: { 'BC-1': 0, 'BC-2': 1500 } });
    expect(settle([e('1', 1000, '2026-11-01')], '2026-12-04').overdue).toBe(1000);
  });

  it('a purchase order is received into the store, owed with a due date, paid, and crates are on deposit', async () => {
    const pils = await mkArt({ name: 'Pils 65 cl', buy: { unit: 'casier', n: 12 }, dep: { n: 3000 }, init: { mag: 12 } });
    const coca = await mkArt({ name: 'Coca', cost: 300, unit: 'btl' });
    const sup = (await ok(keeper, '/api/suppliers', { name: 'Brasserie BB', what: 'Bières', tel: '22 21 40 00', days: 15 })).id;
    expect((await call(keeper, '/api/suppliers', { name: 'brasserie bb' })).statusCode).toBe(400);
    const po = (await ok(keeper, '/api/purchases', { sup, lines: [{ art: pils, qty: 60, cost: 700 }, { art: coca, qty: 24, cost: 300 }], expected: '2026-12-05' })).id;
    expect(po).toBe('BC-0001');
    // partial: 4 crates of Pils, 2 empties back, no Coca yet
    const r1 = await ok(keeper, '/api/purchases/' + po + '/receive', { lines: { [pils]: 48, [coca]: 0 }, empties: { [pils]: 2 } });
    expect(r1).toMatchObject({ status: 'partial', amount: 33600, deposit: 6000 });
    const stock = await ok(manager, '/api/stock');
    const a = stock.arts.find((x: any) => x.id === pils);
    expect(a.qty.mag).toBe(60);
    expect(a.cost).toBe(680); // (12 × 600 + 48 × 700) ÷ 60
    // the stock keeper sees suppliers and orders, not what is owed
    let o = await ok(keeper, '/api/suppliers');
    let s = o.suppliers.find((x: any) => x.id === sup);
    expect(s.balance).toBeUndefined();
    expect(s.crates).toBe(2);
    expect(o.pos[0].owed).toBeUndefined();
    expect(o.debts).toBe(false);
    expect((await call(keeper, '/api/suppliers/' + sup + '/ledger')).statusCode).toBe(403);
    o = await ok(manager, '/api/suppliers');
    s = o.suppliers.find((x: any) => x.id === sup);
    expect(s).toMatchObject({ balance: 39600, crates: 2, cratesValue: 6000, nextDue: addDays(await serviceDay(), 15), overdue: 0 });
    expect(o.pos[0]).toMatchObject({ id: po, status: 'partial', owed: 39600, left: 39600, paid: false });
    expect((await call(keeper, '/api/purchases/' + po + '/cancel', {})).statusCode).toBe(409);
    await ok(keeper, '/api/purchases/' + po + '/close', {});
    // only the manager pays, never more than owed
    expect((await call(keeper, '/api/suppliers/' + sup + '/pay', { amount: 1000, method: 'especes' })).statusCode).toBe(403);
    expect((await call(manager, '/api/suppliers/' + sup + '/pay', { amount: 50000, method: 'especes' })).statusCode).toBe(400);
    await ok(manager, '/api/suppliers/' + sup + '/pay', { amount: 39600, method: 'banque' });
    o = await ok(manager, '/api/suppliers');
    expect(o.pos[0]).toMatchObject({ status: 'received', paid: true, closed: true });
    // two empties go back: a credit of their deposit
    expect((await call(keeper, '/api/deposits', { kind: 'rendu', sup, art: pils, n: 3 })).statusCode).toBe(400);
    await ok(keeper, '/api/deposits', { kind: 'rendu', sup, art: pils, n: 2 });
    o = await ok(manager, '/api/suppliers');
    s = o.suppliers.find((x: any) => x.id === sup);
    expect(s).toMatchObject({ balance: -6000, crates: 0 });
    const led = await ok(manager, '/api/suppliers/' + sup + '/ledger');
    expect(led.entries.map((e: any) => e.kind)).toEqual(['retour', 'paiement', 'consigne', 'facture']);
    expect(led.entries[0].run).toBe(-6000);
    // a customer takes 6 bottles on deposit and brings them back
    const d = await ok(keeper, '/api/deposits', { kind: 'client', cust: 'M. Lawson', what: 'bouteilles Pils', n: 6, amount: 1200 });
    expect((await ok(keeper, '/api/deposits')).clients).toHaveLength(1);
    await ok(keeper, '/api/deposits', { kind: 'client_retour', id: d.id });
    expect((await call(keeper, '/api/deposits', { kind: 'client_retour', id: d.id })).statusCode).toBe(409);
    expect((await ok(keeper, '/api/deposits')).clients).toHaveLength(0);
    expect((await call(waiter, '/api/suppliers')).statusCode).toBe(403);
  });

  it('a write sent again with the same request id is recorded once, for the same account and address only', async () => {
    const sup = (await ok(manager, '/api/suppliers', { name: 'Cave du Golfe', days: 0 })).id;
    const coca = await mkArt({ name: 'Coca', cost: 300 });
    const body = { sup, lines: [{ art: coca, qty: 24, cost: 300 }] };
    const a = await call(manager, '/api/purchases', body, 'rid-1');
    const b = await call(manager, '/api/purchases', body, 'rid-1');
    expect(a.json()).toEqual(b.json());
    expect((await ok(manager, '/api/suppliers')).pos).toHaveLength(1);
    // another account with the same id gets its own answer, and an account not allowed gets no stored one
    const c = await call(keeper, '/api/purchases', body, 'rid-1');
    expect(c.json().id).toBe('BC-0002');
    expect((await call(waiter, '/api/purchases', body, 'rid-1')).statusCode).toBe(403);
    // the same id on another address is a new request
    const d = await call(manager, '/api/suppliers', { name: 'Marché', days: 0 }, 'rid-1');
    expect(d.json().id).toMatch(/^marche_/);
  });

  it('pack prices invoice exactly, split deliveries bring the same crates, and receipts keep their own price', async () => {
    const pils = await mkArt({ name: 'Pils', buy: { unit: 'casier', n: 12 }, dep: { n: 3000 } });
    const sup = (await ok(manager, '/api/suppliers', { name: 'Brasserie', days: 0 })).id;
    // one crate at 1000 F: a unit price of 1000 ÷ 12 still invoices 1000 F
    const po1 = (await ok(manager, '/api/purchases', { sup, lines: [{ art: pils, qty: 12, cost: 1000 / 12 }] })).id;
    expect((await ok(manager, '/api/purchases/' + po1 + '/receive', { lines: { [pils]: 12 } })).amount).toBe(1000);
    // 12 bottles in two deliveries of 6: one crate, as in one delivery
    const po2 = (await ok(manager, '/api/purchases', { sup, lines: [{ art: pils, qty: 24, cost: 100 }] })).id;
    const r1 = await ok(manager, '/api/purchases/' + po2 + '/receive', { lines: { [pils]: 6 } });
    const r2 = await ok(manager, '/api/purchases/' + po2 + '/receive', { lines: { [pils]: 6 } });
    expect(r1.deposit + r2.deposit).toBe(3000);
    // the rest at a new price: the order shows each receipt at its own price
    await ok(manager, '/api/purchases/' + po2 + '/receive', { lines: { [pils]: 12 }, cost: { [pils]: 200 } });
    const o = await ok(manager, '/api/suppliers');
    expect(o.pos.find((p: any) => p.id === po2).amount).toBe(1200 + 2400);
    expect(o.suppliers[0]).toMatchObject({ crates: 3, cratesValue: 9000 }); // 1 crate + 2 crates
  });

  it('empties go back at the deposit that was charged, even after the article changed', async () => {
    const pils = await mkArt({ name: 'Pils', buy: { unit: 'casier', n: 12 }, dep: { n: 3000 } });
    const sup = (await ok(manager, '/api/suppliers', { name: 'Brasserie', days: 0 })).id;
    const po = (await ok(manager, '/api/purchases', { sup, lines: [{ art: pils, qty: 24, cost: 500 }] })).id;
    await ok(manager, '/api/purchases/' + po + '/receive', {});
    const art = (await ok(manager, '/api/stock')).arts.find((x: any) => x.id === pils);
    await ok(manager, '/api/stock/articles', { ...art, dep: { n: 4000 } });
    await ok(manager, '/api/deposits', { kind: 'rendu', sup, art: pils, n: 1 });
    let led = await ok(manager, '/api/suppliers/' + sup + '/ledger');
    expect(led.entries[0]).toMatchObject({ kind: 'retour', amount: -3000 });
    // the deposit is removed from the article: the crate still owed can go back
    await ok(manager, '/api/stock/articles', { ...art, dep: null });
    await ok(manager, '/api/deposits', { kind: 'rendu', sup, art: pils, n: 1 });
    led = await ok(manager, '/api/suppliers/' + sup + '/ledger');
    expect(led.entries[0]).toMatchObject({ kind: 'retour', amount: -3000 });
    expect((await ok(manager, '/api/deposits')).crates).toEqual([]);
  });

  // ---------- customers ----------
  it('customers are kept by the till and the back-office, hidden from other screens, with their visits', async () => {
    const c = { name: 'M. Lawson', tel: '+228 91 45 78 02', wa: true, optin: true, tags: ['Fidèle', 'Fidèle'], birthday: '11-23' };
    expect((await post(app, waiter, cs({ 'client:c1': c }, { 'client:c1': null }))).statusCode).toBe(403);
    const r = await post(app, cashier, cs({ 'client:c1': c }, { 'client:c1': null }));
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, manager);
    expect(s.data.clients).toHaveLength(1);
    expect(s.data.clients[0]).toMatchObject({ id: 'c1', name: 'M. Lawson', tel: '91457802', wa: true, optin: true, tags: ['Fidèle'], birthday: '11-23' });
    expect((await state(app, waiter)).data.clients).toEqual([]);
    expect((await post(app, cashier, cs({ 'client:c2': { ...c, tel: '', birthday: '02-31' } }, { 'client:c2': null }))).statusCode).toBe(400);
    expect((await post(app, cashier, cs({}, { 'client:c1': s.revs['client:c1'] }, { del: ['client:c1'] }))).statusCode).toBe(403);
    // a ticket attached to the customer counts as a visit
    await post(app, manager, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }));
    const s2 = await state(app, manager);
    await post(app, cashier, cs({ 'paid:E1-p1': { id: 'E1-p1', src: 'E1', w: 'kossi', status: 'paid', recv: 7500, doc: 'ticket', lines: [], client: 'c1' } }, { 'paid:E1-p1': null, 'order:E1': s2.revs['order:E1'] }, { del: ['order:E1'] }));
    const st = await ok(manager, '/api/customers/stats');
    expect(st.stats.c1).toMatchObject({ visits: 1, spent: 7500 });
    expect((await call(manager, '/api/customers/campaigns', { channel: 'whatsapp', audience: 'Tous', message: 'Bonjour {prénom}', n: 1 })).statusCode).toBe(200);
    expect((await ok(manager, '/api/customers/campaigns')).campaigns).toHaveLength(1);
    expect((await call(cashier, '/api/customers/campaigns')).statusCode).toBe(403);
  });
});
