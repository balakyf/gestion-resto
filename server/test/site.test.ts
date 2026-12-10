import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { dayOf } from '../src/tablet.js';
import { applyChangeset } from '../src/changes.js';
import { CUSTOMER } from '../src/publicUser.js';
import { siteRoutes, MAX_REQUESTS } from '../src/site.js';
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

describe('public routes', () => {
  let app: FastifyInstance, pub: FastifyInstance, till: string, manager: string, clock: Date;
  const book = { day: '2026-12-08', at: '19:30', n: 4, zone: 'Terrasse', name: 'Afi', tel: '90 12 34 56' };
  const party = { type: 'Anniversaire', day: '2027-01-15', space: 'Paillote', guests: 40, name: 'Kossi', tel: '91000000', notes: 'Gâteau' };
  const ip = () => '10.2.0.' + Math.floor(Math.random() * 250);
  const sendBooking = (payload: object) => pub.inject({ method: 'POST', url: '/api/site/booking', payload, remoteAddress: ip() });
  const sendEvent = (payload: object) => pub.inject({ method: 'POST', url: '/api/site/event', payload, remoteAddress: ip() });
  const randTel = () => '9' + Math.floor(1e6 + Math.random() * 8e6);
  const setHours = async (online: object) => {
    const s = await state(app, manager);
    expect((await post(app, manager, cs({ settings: { ...s.data.settings, online } }, { settings: s.revs.settings ?? null }))).statusCode).toBe(200);
  };

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    clock = new Date('2026-12-07T12:00:00Z'); // a Monday, noon in Lomé
    pub = Fastify();
    siteRoutes(pub, { now: () => clock });
    await pub.ready();
    await mkStaff('ama', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    till = await login(app, 'ama'); manager = await login(app, 'selom');
  });

  it('a booking request is saved for the Caisse, never confirmed by the customer', async () => {
    const r = await sendBooking({ ...book, status: 'upcoming', table: 'E1', id: 'x' });
    expect(r.statusCode, r.body).toBe(200);
    const s = await state(app, till);
    expect(s.data.resa[r.json().id]).toMatchObject({ status: 'request', table: '', zone: 'Terrasse', tel: '90123456', n: 4, web: true, by: 'Client' });
    expect((await pool.query(`SELECT text FROM activity_log ORDER BY id DESC LIMIT 1`)).rows[0].text).toBe('Réservation en ligne reçue · Afi · 4 pers. · 2026-12-08 19:30');
  });

  it('refuses a past time today, a closed weekday, a wrong size, time or area, and too far ahead', async () => {
    expect((await sendBooking({ ...book, day: '2026-12-07', at: '12:00' })).statusCode).toBe(400);
    expect((await sendBooking({ ...book, day: '2026-12-07', at: '19:00' })).statusCode).toBe(200);
    expect((await sendBooking({ ...book, day: '2027-02-05', tel: randTel() })).statusCode).toBe(200);
    await setHours({ from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] });
    expect((await sendBooking({ ...book, day: '2026-12-13', tel: randTel() })).statusCode).toBe(400);
    for (const bad of [{ n: 0 }, { n: 9 }, { n: 2.5 }, { at: '18:00' }, { zone: 'Cuisine' }, { day: '2027-02-06' }, { day: '2026-12-06' }, { day: '8/12' }, { name: ' ' }, { tel: '9012' }])
      expect((await sendBooking({ ...book, tel: randTel(), ...bad })).statusCode).toBe(400);
  });

  it('the Caisse confirms a request with a table, keeping where it came from', async () => {
    const id = (await sendBooking(book)).json().id;
    const s = await state(app, till);
    const r = await post(app, till, cs({ ['resa:' + id]: { ...s.data.resa[id], status: 'upcoming', table: 'T4' } }, { ['resa:' + id]: s.revs['resa:' + id] }));
    expect(r.statusCode, r.body).toBe(200);
    const saved = (await pool.query(`SELECT value FROM entities WHERE key = $1`, ['resa:' + id])).rows[0].value;
    expect(saved).toMatchObject({ status: 'upcoming', table: 'T4', web: true, zone: 'Terrasse', by: 'Client' });
  });

  it('bookings are taken while online orders are paused', async () => {
    await post(app, till, cs({ online: { paused: true, by: 'Ama', at: 1 } }, { online: null }));
    expect((await sendBooking(book)).statusCode).toBe(200);
  });

  it('one phone written three ways has at most 3 requests waiting, bookings and events together', async () => {
    expect((await sendBooking({ ...book, tel: '90 12 34 56' })).statusCode).toBe(200);
    expect((await sendBooking({ ...book, tel: '+228 90123456' })).statusCode).toBe(200);
    expect((await sendEvent({ ...party, tel: '22890123456' })).statusCode).toBe(200);
    const r = await sendBooking({ ...book, tel: '90-12-34-56' });
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toBe('Vos demandes précédentes attendent notre appel. Nous vous appelons très vite.');
  });

  it('at most 30 requests wait in total', async () => {
    expect(MAX_REQUESTS).toBe(30);
    for (let i = 0; i < MAX_REQUESTS; i++) expect((await sendBooking({ ...book, tel: '9' + String(1000000 + i) })).statusCode).toBe(200);
    const r = await sendEvent({ ...party, tel: '97777777' });
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toBe('Trop de demandes en attente pour le moment. Appelez-nous.');
  });

  it('a bad request does not count against the phone', async () => {
    for (let i = 0; i < 5; i++) expect((await sendBooking({ ...book, n: 0 })).statusCode).toBe(400);
    expect((await sendBooking(book)).statusCode).toBe(200);
  });

  it('an event request is saved; a date today or over a year ahead is refused', async () => {
    const r = await sendEvent({ ...party, status: 'confirmed' });
    expect(r.statusCode, r.body).toBe(200);
    expect((await state(app, till)).data.events[r.json().id]).toMatchObject({ status: 'request', guests: 40, space: 'Paillote', by: 'Client', notes: 'Gâteau' });
    expect((await pool.query(`SELECT text FROM activity_log ORDER BY id DESC LIMIT 1`)).rows[0].text).toBe('Demande d’événement reçue · Anniversaire · Kossi · 40 invités · 2027-01-15');
    expect((await sendEvent({ ...party, day: '2026-12-07', tel: '91000001' })).statusCode).toBe(400);
    expect((await sendEvent({ ...party, day: '2026-12-08', tel: '91000004' })).statusCode).toBe(200);
    expect((await sendEvent({ ...party, day: '2027-12-08', tel: '91000002' })).statusCode).toBe(400);
    expect((await sendEvent({ ...party, guests: 8, tel: '91000003' })).statusCode).toBe(400);
  });

  it('past records: admin only, 90 days back, newest first', async () => {
    const r = (id: string, day: string) => ({ [id]: { day, at: '20:00', name: 'Afi', n: 2, tel: '90123456', table: 'E1', note: '', status: 'seated' } });
    const recent = dayOf(Date.now() - 10 * 86400000), older = dayOf(Date.now() - 5 * 86400000), old = dayOf(Date.now() - 200 * 86400000);
    const set = { ...r('resa:a', recent), ...r('resa:b', old), ...r('resa:c', older), 'event:e': { ...party, tel: '91000000', day: recent, status: 'confirmed', staffNote: '' } };
    expect((await post(app, manager, cs(set, Object.fromEntries(Object.keys(set).map(k => [k, null]))))).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/site/past?days=90', headers: { cookie: till } })).statusCode).toBe(403);
    const p = await app.inject({ method: 'GET', url: '/api/site/past?days=90', headers: { cookie: manager } });
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json().resa.map((x: any) => x.id)).toEqual(['c', 'a']);
    expect(p.json().events.map((x: any) => x.id)).toEqual(['e']);
  });
});
