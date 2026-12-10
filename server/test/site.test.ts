import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { dayOf } from '../src/tablet.js';
import { applyChangeset } from '../src/changes.js';
import { CUSTOMER } from '../src/publicUser.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, ALL_ACCESS, ALL_PERMS } from './helpers.js';

afterAll(async () => { await pool.end(); });

describe('booking and event records', () => {
  let app: FastifyInstance, cashier: string, kitchen: string, manager: string;
  const today = dayOf(Date.now());
  const resa = (o: Record<string, unknown> = {}) => ({ day: today, at: '20:00', name: 'Afi', n: 4, tel: '90123456', table: 'E1', note: '', status: 'upcoming', ...o });
  const ev = { type: 'Anniversaire', day: '2099-03-01', space: 'Paillote', guests: 30, name: 'Afi', tel: '90123456', notes: '', status: 'request', staffNote: '' };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('ama', ['cuisine']);
    await mkStaff('awa', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    kitchen = await login(app, 'ama'); cashier = await login(app, 'awa'); manager = await login(app, 'selom');
  });

  it('a request needs no table; a confirmed booking does', async () => {
    expect((await post(app, cashier, cs({ 'resa:q1': resa({ table: '', status: 'request', zone: 'Terrasse' }) }, { 'resa:q1': null }))).statusCode).toBe(200);
    expect((await post(app, cashier, cs({ 'resa:q2': resa({ table: '', status: 'refused' }) }, { 'resa:q2': null }))).statusCode).toBe(200);
    expect((await post(app, cashier, cs({ 'resa:q3': resa({ table: '', status: 'upcoming' }) }, { 'resa:q3': null }))).statusCode).toBe(400);
    expect((await state(app, cashier)).data.resa.q1).toMatchObject({ status: 'request', table: '', zone: 'Terrasse' });
  });

  it('the customer user may only create a request from the site, never change one', async () => {
    const mk = (v: object, base: Record<string, number | null> = { 'resa:c1': null }) => applyChangeset(CUSTOMER, cs({ 'resa:c1': v }, base));
    await expect(mk(resa({ status: 'upcoming', web: true }))).rejects.toMatchObject({ status: 403 });
    await expect(mk(resa({ status: 'request', table: '' }))).rejects.toMatchObject({ status: 403 });
    await mk(resa({ status: 'request', table: '', web: true }));
    const rev = (await state(app, manager)).revs['resa:c1'];
    await expect(mk(resa({ status: 'refused', table: '', web: true }), { 'resa:c1': rev })).rejects.toMatchObject({ status: 403 });
  });

  it('events: caisse and admin keep them, the kitchen does not; only admin deletes', async () => {
    expect((await post(app, kitchen, cs({ 'event:e1': ev }, { 'event:e1': null }))).statusCode).toBe(403);
    expect((await post(app, cashier, cs({ 'event:e1': ev }, { 'event:e1': null }))).statusCode).toBe(200);
    for (const bad of [{ type: 'Fête' }, { space: 'Cuisine' }, { guests: 8 }, { guests: 501 }, { tel: '9012' }, { day: '01/03' }, { status: 'maybe' }, { name: ' ' }])
      expect((await post(app, cashier, cs({ 'event:e2': { ...ev, ...bad } }, { 'event:e2': null }))).statusCode).toBe(400);
    const s = await state(app, cashier);
    expect(s.data.events.e1).toMatchObject({ status: 'request', by: 'Awa T.' });
    const done = await post(app, cashier, cs({ 'event:e1': { ...s.data.events.e1, status: 'confirmed', staffNote: 'Devis 450 000 F' } }, { 'event:e1': s.revs['event:e1'] }));
    expect(done.statusCode, done.body).toBe(200);
    const s2 = await state(app, cashier);
    expect(s2.data.events.e1).toMatchObject({ status: 'confirmed', doneBy: 'Awa T.', staffNote: 'Devis 450 000 F', by: 'Awa T.' });
    expect((await post(app, cashier, cs({}, { 'event:e1': s2.revs['event:e1'] }, { del: ['event:e1'] }))).statusCode).toBe(403);
    expect((await post(app, manager, cs({}, { 'event:e1': s2.revs['event:e1'] }, { del: ['event:e1'] }))).statusCode).toBe(200);
  });

  it('the customer user may only create an event request', async () => {
    await expect(applyChangeset(CUSTOMER, cs({ 'event:c2': { ...ev, status: 'confirmed', web: true } }, { 'event:c2': null }))).rejects.toMatchObject({ status: 403 });
    await applyChangeset(CUSTOMER, cs({ 'event:c2': { ...ev, web: true } }, { 'event:c2': null }));
    expect((await state(app, cashier)).data.events.c2).toMatchObject({ status: 'request', by: 'Client' });
  });

  it('screens get unhandled requests whatever their day, other old records not', async () => {
    const r = await post(app, cashier, cs({
      'resa:old': resa({ day: '2020-01-01', table: '', status: 'request' }), 'resa:gone': resa({ day: '2020-01-01' }),
      'event:old': { ...ev, day: '2020-01-01' }, 'event:done': { ...ev, day: '2020-01-01', status: 'refused' },
    }, { 'resa:old': null, 'resa:gone': null, 'event:old': null, 'event:done': null }));
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, cashier);
    expect(Object.keys(s.data.resa)).toEqual(['old']);
    expect(Object.keys(s.data.events)).toEqual(['old']);
  });
});
