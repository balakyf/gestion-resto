import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { dayOf } from '../src/tablet.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

describe('reservations and the waiter’s history', () => {
  let app: FastifyInstance, waiter: string, kitchen: string, cashier: string, manager: string;
  const today = dayOf(Date.now());
  const resa = (o: Record<string, unknown> = {}) => ({ day: today, at: '20:00', name: 'M. Lawson', n: 4, tel: '90 00 00 00', table: 'E1', note: '', status: 'upcoming', ...o });

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('ama', ['cuisine']);
    await mkStaff('awa', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); kitchen = await login(app, 'ama'); cashier = await login(app, 'awa'); manager = await login(app, 'selom');
  });
  afterAll(async () => { await pool.end(); });

  it('a waiter takes a reservation; the server signs it and every screen gets it', async () => {
    const r = await post(app, waiter, cs({ 'resa:r1': resa({ by: 'someone else' }) }, { 'resa:r1': null }));
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, cashier);
    expect(s.data.resa.r1).toMatchObject({ id: 'r1', name: 'M. Lawson', n: 4, table: 'E1', by: 'Kossi T.', status: 'upcoming' });
    const seated = await post(app, waiter, cs({ 'resa:r1': { ...s.data.resa.r1, status: 'seated' } }, { 'resa:r1': s.revs['resa:r1'] }));
    expect(seated.statusCode).toBe(200);
    expect((await state(app, waiter)).data.resa.r1).toMatchObject({ status: 'seated', doneBy: 'Kossi T.', by: 'Kossi T.' });
  });

  it('refuses a reservation without a name, phone, table, or with a wrong day, time or size', async () => {
    for (const bad of [{ name: ' ' }, { tel: '' }, { table: '' }, { day: '04/12' }, { at: '25:00' }, { n: 0 }, { n: 2.5 }, { status: 'maybe' }]) {
      expect((await post(app, waiter, cs({ 'resa:r2': resa(bad) }, { 'resa:r2': null }))).statusCode).toBe(400);
    }
  });

  it('the kitchen takes none; only the manager deletes one, the others cancel it', async () => {
    expect((await post(app, kitchen, cs({ 'resa:r3': resa() }, { 'resa:r3': null }))).statusCode).toBe(403);
    await post(app, waiter, cs({ 'resa:r3': resa() }, { 'resa:r3': null }));
    const s = await state(app, waiter);
    expect((await post(app, waiter, cs({}, { 'resa:r3': s.revs['resa:r3'] }, { del: ['resa:r3'] }))).statusCode).toBe(403);
    expect((await post(app, manager, cs({}, { 'resa:r3': s.revs['resa:r3'] }, { del: ['resa:r3'] }))).statusCode).toBe(200);
  });

  it('screens get reservations from yesterday on, not older ones', async () => {
    await post(app, waiter, cs({ 'resa:old': resa({ day: '2020-01-01' }), 'resa:new': resa({ day: '2099-01-01' }) }, { 'resa:old': null, 'resa:new': null }));
    const s = await state(app, waiter);
    expect(Object.keys(s.data.resa)).toEqual(['new']);
  });

  it('a waiter’s history lists the bills of their tables paid over 30 days, only theirs', async () => {
    await mkStaff('afi', ['tablette']);
    const afi = await login(app, 'afi');
    await post(app, waiter, cs({ 'order:E1': order([line({ uid: 'a' })]) }, { 'order:E1': null }));
    await post(app, afi, cs({ 'order:E2': order([line({ uid: 'b' })], { w: 'afi' }) }, { 'order:E2': null }));
    expect((await post(app, cashier, cs({ shift: { closed: false, float: 0 } }, { shift: null }))).statusCode).toBe(200);
    const s = await state(app, cashier);
    for (const [t, w] of [['E1', 'kossi'], ['E2', 'afi']]) {
      const r = await post(app, cashier, cs({ ['paid:' + t]: { id: t, src: t, w, g: 2, zone: 'Esplanade', recv: 10000, doc: 'ticket', lines: [] } }, { ['paid:' + t]: null, ['order:' + t]: s.revs['order:' + t] }, { del: ['order:' + t] }));
      expect(r.statusCode, r.body).toBe(200);
    }
    const h = (await app.inject({ method: 'GET', url: '/api/me/history', headers: { cookie: waiter } })).json();
    expect(h.bills).toHaveLength(1);
    expect(h.bills[0]).toMatchObject({ src: 'E1', zone: 'Esplanade', g: 2, total: 7500, lines: [{ name: 'Poulet braisé', qty: 1, unit: 7500 }] });
  });
});
