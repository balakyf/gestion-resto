import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { tableKey } from '../src/qr.js';
import { noticesOf, okEndpoint, recipients, setSender } from '../src/push.js';
import { resetDb, appForTest, mkStaff, login, cs, post, line, order, ALL_ACCESS, ALL_PERMS } from './helpers.js';

const FCM = (n: string) => 'https://fcm.googleapis.com/fcm/send/' + n;
const KEYS = { p256dh: 'BPa1b2c3', auth: 'xyz_-9' };

describe('phone notifications', () => {
  let app: FastifyInstance, kossi: string, ama: string, cook: string, manager: string;
  let sent: { endpoint: string; payload: any }[];
  const sub = (cookie: string, endpoint: string) => app.inject({ method: 'POST', url: '/api/push/sub', headers: { cookie }, payload: { endpoint, keys: KEYS } });
  const to = () => sent.map(s => s.endpoint).sort();

  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('ama', ['tablette']);
    await mkStaff('cook', ['cuisine']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    kossi = await login(app, 'kossi'); ama = await login(app, 'ama'); cook = await login(app, 'cook'); manager = await login(app, 'selom');
    const r = await post(app, manager, cs({ floor: { zones: [{ id: 'z1', name: 'Terrasse' }], tables: [{ id: 'E1', zone: 'z1', seats: 4 }, { id: 'E2', zone: 'z1', seats: 2 }] } }, { floor: null }));
    expect(r.statusCode, r.body).toBe(200);
    sent = [];
    setSender(async (s, payload) => { sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) }); });
  });
  afterEach(() => { setSender(); });
  afterAll(async () => { await pool.end(); });

  it('accepts only the browsers’ push services, and a locked tablet stops them', async () => {
    expect(okEndpoint('https://evil.example.com/x')).toBe(false);
    expect(okEndpoint('http://fcm.googleapis.com/x')).toBe(false);
    expect(okEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(okEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(okEndpoint('https://web.push.apple.com/abc')).toBe(true);
    expect((await sub(kossi, 'https://127.0.0.1/x')).statusCode).toBe(400);
    expect((await sub(kossi, FCM('k'))).statusCode).toBe(200);
    expect((await pool.query('SELECT staff_id FROM push_subs')).rows).toEqual([{ staff_id: 'kossi' }]);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie: kossi } });
    expect((await pool.query('SELECT count(*)::int AS n FROM push_subs')).rows[0].n).toBe(0);
  });

  it('a call from a free table rings every waiter; from a served table, only its waiter', async () => {
    await sub(kossi, FCM('k')); await sub(ama, FCM('a'));
    const k = await tableKey('E1');
    const ping = (t: string, key: string) => app.inject({ method: 'POST', url: '/api/qr/ping', payload: { t, k: key, kind: 'call' }, remoteAddress: '10.0.0.' + Math.floor(Math.random() * 200) });
    expect((await ping('E1', k)).statusCode).toBe(200);
    await vi.waitFor(() => expect(to()).toEqual([FCM('a'), FCM('k')]));
    expect(sent[0].payload).toMatchObject({ title: 'Un client vous appelle', body: 'Table E1 appelle un serveur', url: '/tablette' });

    sent = [];
    expect((await post(app, kossi, cs({ 'order:E2': order([line()]) }, { 'order:E2': null }))).statusCode).toBe(200);
    expect((await ping('E2', await tableKey('E2'))).statusCode).toBe(200);
    await vi.waitFor(() => expect(to()).toEqual([FCM('k')]));
  });

  it('dishes marked ready ring their waiter once', async () => {
    await sub(kossi, FCM('k')); await sub(ama, FCM('a'));
    const l = line();
    const r1 = await post(app, kossi, cs({ 'order:E1': order([l]) }, { 'order:E1': null }));
    expect(r1.statusCode, r1.body).toBe(200);
    const rev = r1.json().revs['order:E1'];
    const r2 = await post(app, cook, cs({ 'order:E1': order([{ ...l, status: 'ready' }], { ready: true }) }, { 'order:E1': rev }));
    expect(r2.statusCode, r2.body).toBe(200);
    await vi.waitFor(() => expect(to()).toEqual([FCM('k')]));
    expect(sent[0].payload).toMatchObject({ title: 'Plats prêts en cuisine', body: 'Table E1 · 1 × Poulet braisé' });
  });

  it('a ready line split onto another bill rings nothing new', async () => {
    const before = { 'order:E1': order([line({ uid: 'u1', status: 'ready', qty: 2 })]) };
    const after = { 'order:E1': { value: order([line({ uid: 'u1~a', status: 'ready' }), line({ uid: 'u1~b', status: 'ready' })]), rev: 2 } };
    expect(await noticesOf({ set: after, del: [], prev: before }, async () => null)).toEqual([]);
    // written outside a changeset: no before, no notice
    expect(await noticesOf({ set: after, del: [] }, async () => null)).toEqual([]);
  });

  it('a free table goes to the waiters clocked in, or to all when nobody is', () => {
    const rows = [{ staff_id: 'kossi', on_duty: true }, { staff_id: 'ama', on_duty: false }] as any[];
    expect(recipients({ to: null, title: '', body: '', tag: '' }, rows).map(r => r.staff_id)).toEqual(['kossi']);
    expect(recipients({ to: null, title: '', body: '', tag: '' }, rows.map(r => ({ ...r, on_duty: false }))).map(r => r.staff_id)).toEqual(['kossi', 'ama']);
    expect(recipients({ to: 'ama', title: '', body: '', tag: '' }, rows).map(r => r.staff_id)).toEqual(['ama']);
  });
});
