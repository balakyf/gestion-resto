import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { summarize, type TimeRow } from '../src/times.js';
import { resetDb, appForTest, mkStaff, login, state, post, cs, line, order, TEST_CARTE, ALL_ACCESS, ALL_PERMS } from './helpers.js';

const MIN = 60000, T0 = Date.parse('2026-12-20T19:00:00Z');
/** a line sent at 19:00, with its other moments in minutes after that */
const row = (o: Partial<TimeRow> & { ok?: number; done?: number; out?: number } = {}): TimeRow => {
  const { ok = 2, done, out, ...r } = o, sent = r.sent ?? T0, at = (m?: number) => (m == null ? null : sent + m * MIN);
  return { w: 'kossi', item: 'poulet', name: 'Poulet braisé', tid: 'E1', kind: 'table', round: 'r1', day: '2026-12-20', hour: 19, sent, accepted: at(ok), ready: at(done), served: at(out), cancelled: false, cancelledAt: null, unavail: false, ...r };
};
const LATER = T0 + 24 * 3600000;

describe('service times: figures', () => {
  it('averages each step and shares out on time, late and very late', () => {
    const t = summarize([row({ done: 10, out: 12 }), row({ done: 24, out: 34 }), row({ done: 32, out: 33 })], TEST_CARTE, 'cuisine', LATER).total;
    expect(t).toMatchObject({ n: 3, avg: 22, accept: 2, prep: 20, late: 2, onTime: 1, bitLate: 1, veryLate: 1, forgotten: 0 });
    expect(t.serve).toBe(4.3);
    expect(t.wait).toBe(26.3);
  });

  it('uses the limit of the category, and the station default for a dish gone from the menu', () => {
    const carte = { ...TEST_CARTE, cats: TEST_CARTE.cats.map(c => (c.id === 'grillades' ? { ...c, late: 35 } : c)) };
    const s = summarize([row({ done: 30 }), row({ item: 'gone', name: 'Ancien plat', done: 30 })], carte, 'cuisine', LATER);
    expect(s.total.late).toBe(1);
    expect(s.items.map(i => [i.name, i.cat, i.limit, i.late])).toEqual([['Ancien plat', '', 20, 1], ['Poulet braisé', 'Grillades', 35, 0]]);
    expect(s.worst).toHaveLength(1);
    expect(s.worst[0]).toMatchObject({ name: 'Ancien plat', mins: 30, limit: 20 });
    expect(summarize([row({ item: 'pils', done: 9 })], TEST_CARTE, 'bar', LATER).total.late).toBe(1);
  });

  it('leaves out forgotten ticks, dishes still cooking and clocks that disagree', () => {
    const s = summarize([row({ done: 10 }), row({ done: 400 }), row(), row({ sent: LATER - 5 * MIN }), row({ done: -10 }), row({ ok: -1, done: 12 })], TEST_CARTE, 'cuisine', LATER);
    expect(s.total).toMatchObject({ n: 2, avg: 11, accept: 1, forgotten: 2 });
  });

  it('counts cancellations apart, with the time already waited', () => {
    const c = (m: number, o: Partial<TimeRow> & { done?: number } = {}) => row({ cancelled: true, cancelledAt: T0 + m * MIN, ...o });
    const s = summarize([row({ done: 10 }), c(15), c(25), c(30, { done: 20 }), c(1, { unavail: true })], TEST_CARTE, 'cuisine', LATER);
    expect(s.total.n).toBe(1);
    expect(s.cancels).toEqual({ before: 2, waited: 20, after: 1, unavail: 1 });
  });

  it('gives hours in service order, weekdays, first-to-last gap, waiters and kinds of order', () => {
    const s = summarize([
      row({ done: 10, out: 11 }), row({ done: 18, out: 28 }), // same round: 8 minutes apart
      row({ hour: 1, tid: 'E2', done: 10, w: 'ama', out: 12 }), row({ day: '2026-12-21', tid: 'A-001', kind: 'take', done: 5 }),
    ], TEST_CARTE, 'cuisine', LATER);
    expect(s.hours.map(h => [h.h, h.n])).toEqual([[19, 3], [1, 1]]);
    expect(s.weekdays.map(d => [d.d, d.n])).toEqual([[1, 1], [7, 3]]); // the 20th is a Sunday
    expect(s.firstLast).toEqual({ n: 1, avg: 8 });
    expect(s.waiters).toEqual([{ w: 'kossi', n: 2, serve: 5.5, long: 1 }, { w: 'ama', n: 1, serve: 2, long: 0 }]);
    expect(s.counter).toBe(1);
    expect(s.kinds.map(k => [k.kind, k.n, k.wait])).toEqual([['table', 3, 17], ['take', 1, null]]);
  });

  it('has nothing to say about an empty range', () => {
    expect(summarize([], TEST_CARTE, 'bar', LATER)).toMatchObject({ total: { n: 0, accept: null, serve: null }, items: [], worst: [], firstLast: { n: 0, avg: null } });
  });
});

describe('service times: keeping them', () => {
  let app: FastifyInstance, manager: string, waiter: string;
  const get = (cookie: string, url: string) => app.inject({ method: 'GET', url, headers: { cookie } });
  const settle = () => new Promise(r => setTimeout(r, 150));
  const save = async (key: string, o: unknown) => {
    const s = await state(app, manager), r = await post(app, manager, cs({ [key]: o }, { [key]: s.revs[key] ?? null }));
    expect(r.statusCode, r.body).toBe(200);
    await settle();
  };
  const stats = async () => (await pool.query('SELECT * FROM line_stats ORDER BY uid')).rows;

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    await mkStaff('kossi', ['tablette']);
    await mkStaff('chef', ['cuisine']);
    manager = await login(app, 'selom'); waiter = await login(app, 'kossi');
  });
  afterAll(async () => { await pool.end(); });

  it('follows a dish from sent to served, and keeps its times once the order is gone', async () => {
    const now = Date.now(), sent = now - 30 * MIN;
    const l = line({ uid: 'a', sentAt: sent }), d = line({ uid: 'z', status: 'draft' });
    await save('order:E1', order([l, d]));
    await save('order:E1', order([{ ...l, status: 'prep', acceptedAt: sent + 3 * MIN }, d]));
    await save('order:E1', order([{ ...l, status: 'ready', acceptedAt: sent + 3 * MIN, readyAt: sent + 25 * MIN }, d]));
    await save('order:E1', order([{ ...l, status: 'served', acceptedAt: sent + 3 * MIN, readyAt: sent + 25 * MIN }, d]));
    const s = await state(app, manager);
    expect((await post(app, manager, cs({}, { 'order:E1': s.revs['order:E1'] }, { del: ['order:E1'] }))).statusCode).toBe(200);
    expect((await stats()).map(x => x.uid)).toEqual(['a']);
    const day = (t: number) => new Date(t - 5 * 3600000).toISOString().slice(0, 10);
    const r = await get(manager, '/api/times?from=' + day(sent) + '&to=' + day(now));
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().total).toMatchObject({ n: 1, avg: 25, accept: 3, prep: 22, late: 1 });
    expect(r.json().total.serve).toBeCloseTo(5, 0);
    expect(r.json().since).toBeCloseTo(sent, -1);
    expect((await get(manager, '/api/times?station=bar&from=' + day(sent) + '&to=' + day(now))).json().total.n).toBe(0);
  });

  it('a ticket put back to pay, and a line split between two bills, change nothing', async () => {
    const sent = Date.now() - 20 * MIN, l = line({ uid: 'a', qty: 2, status: 'ready', sentAt: sent, readyAt: sent + 10 * MIN });
    await save('order:E1', order([l]));
    await save('order:E1-R123456', order([{ ...l, status: 'served', sentAt: Date.now(), readyAt: undefined }, line({ uid: 'E1-R123456-1', status: 'served' })], { w: null }));
    await save('order:E1-B', order([{ ...l, uid: 'a~x1', qty: 1 }]));
    const rows = await stats();
    expect(rows.find(r => r.uid === 'a').sent_at.getTime()).toBe(sent);
    expect(rows.find(r => r.uid === 'a').served_at).toBeNull();
    expect(rows.map(r => r.uid)).toEqual(['a', 'a~x1']);
    const from = new Date(sent - 5 * 3600000).toISOString().slice(0, 10), to = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
    expect((await get(manager, '/api/times?from=' + from + '&to=' + to)).json().total).toMatchObject({ n: 1, avg: 10 });
  });

  it('a screen whose clock is ahead cannot write a time in the future', async () => {
    await save('order:E1', order([line({ uid: 'a', status: 'ready', readyAt: Date.now() + 3600000 })]));
    expect((await stats())[0].ready_at.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('a phone order does not put the cook in the waiters’ performance', async () => {
    await save('order:A-001', order([line({ uid: 'a', status: 'ready', readyAt: Date.now() })], { w: 'chef', kind: 'take' }));
    expect((await get(manager, '/api/team/perf')).json().rows).toEqual([]);
  });

  it('is for the manager, or an account that may see the reports', async () => {
    expect((await get(waiter, '/api/times')).statusCode).toBe(403);
    expect((await get(manager, '/api/times?from=2026-12-02&to=2026-12-01')).statusCode).toBe(400);
  });
});
