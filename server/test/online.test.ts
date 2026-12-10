import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { inHours, onlineState, onlineRoutes, MAX_WAITING } from '../src/online.js';
import { buildApp } from '../src/app.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, ALL_ACCESS, ALL_PERMS, TEST_CARTE } from './helpers.js';

const at = (iso: string) => new Date(iso);
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

describe('online orders', () => {
  afterAll(async () => { await pool.end(); });

  describe('opening hours', () => {
    it('default hours are 11:00 to 22:30 every day, in Lomé time', () => {
      expect(inHours(undefined, at('2026-12-07T10:59:00Z'))).toBe(false);
      expect(inHours(undefined, at('2026-12-07T11:00:00Z'))).toBe(true);
      expect(inHours(undefined, at('2026-12-07T22:29:00Z'))).toBe(true);
      expect(inHours(undefined, at('2026-12-07T22:30:00Z'))).toBe(false);
    });

    it('a closing time before the opening time closes after midnight', () => {
      const h = { from: '18:00', to: '02:00', days: ALL_DAYS };
      expect(inHours(h, at('2026-12-07T01:30:00Z'))).toBe(true);
      expect(inHours(h, at('2026-12-07T02:00:00Z'))).toBe(false);
      expect(inHours(h, at('2026-12-07T17:59:00Z'))).toBe(false);
      expect(inHours(h, at('2026-12-07T18:00:00Z'))).toBe(true);
    });

    it('a closed day of the week stays closed', () => {
      const h = { from: '11:00', to: '22:30', days: [1, 2, 3, 4, 5, 6] };
      expect(inHours(h, at('2026-12-06T12:00:00Z'))).toBe(false); // Sunday
      expect(inHours(h, at('2026-12-07T12:00:00Z'))).toBe(true); // Monday
    });
  });

  describe('pause switch', () => {
    let app: FastifyInstance;
    beforeEach(async () => {
      await resetDb();
      app = await appForTest();
      await mkStaff('kossi', ['tablette']);
      await mkStaff('ama', ['caisse']);
    });

    it('only the till or the back-office can pause online orders', async () => {
      const waiter = await login(app, 'kossi'), till = await login(app, 'ama');
      const pause = { online: { paused: true, by: 'x', at: 1 } };
      expect((await post(app, waiter, cs(pause, { online: null }))).statusCode).toBe(403);
      const r = await post(app, till, cs(pause, { online: null }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await state(app, till)).data.online.paused).toBe(true);
    });

    it('ordering is open only inside the hours and when not paused', async () => {
      const till = await login(app, 'ama');
      const noon = at('2026-12-07T12:00:00Z');
      expect(await onlineState(noon)).toMatchObject({ open: true, reason: null });
      expect(await onlineState(at('2026-12-07T23:00:00Z'))).toMatchObject({ open: false, reason: 'hours' });
      await post(app, till, cs({ online: { paused: true, by: 'Ama', at: 1 } }, { online: null }));
      expect(await onlineState(noon)).toMatchObject({ open: false, reason: 'paused' });
      const s = await state(app, till);
      await post(app, till, cs({ online: { paused: false, by: 'Ama', at: 2 } }, { online: s.revs.online }));
      expect(await onlineState(noon)).toMatchObject({ open: true, reason: null });
    });
  });

  describe('public API', () => {
    let app: FastifyInstance, pub: FastifyInstance, till: string, manager: string, clock: Date;
    const NOON = at('2026-12-07T12:00:00Z');
    const pouletEntier = { id: 'poulet', qty: 1, sel: { 0: [1], 1: [0], 2: [1] }, note: '' };
    const afi = { name: 'Afi', tel: '90 12 34 56', addr: 'Bè Kpota', landmark: '', note: '' };
    const get = (url: string) => pub.inject({ method: 'GET', url });
    const send = (payload: object) => pub.inject({ method: 'POST', url: '/api/online/order', payload, remoteAddress: '10.1.0.' + Math.floor(Math.random() * 200) });
    const statusOf = async (id: string) => { const r = await get('/api/online/status?id=' + id); return { code: r.statusCode, body: r.body, json: r.json() }; };
    const order1 = async () => { const r = await send({ lines: [pouletEntier], ...afi }); expect(r.statusCode, r.body).toBe(200); return r.json().id as string; };

    beforeEach(async () => {
      await resetDb();
      app = await appForTest();
      clock = NOON;
      pub = Fastify();
      onlineRoutes(pub, { now: () => clock });
      await pub.ready();
      await mkStaff('ama', ['caisse']);
      await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
      till = await login(app, 'ama'); manager = await login(app, 'selom');
      expect((await post(app, manager, cs({ settings: { name: 'Au Village', phone: '22 21 00 00' } }, { settings: null }))).statusCode).toBe(200);
    });

    it('shows the menu on sale and whether ordering is open', async () => {
      const m = (await get('/api/online/menu')).json();
      expect(m).toMatchObject({ name: 'Au Village', phone: '22 21 00 00', soldout: [], open: true, reason: null, hours: { from: '11:00', to: '22:30' } });
      expect(m.items.map((i: any) => i.id)).toEqual(['poulet', 'pils', 'riz']);
      expect(m.zones).toEqual({});
      clock = at('2026-12-07T23:00:00Z');
      expect((await get('/api/online/menu')).json()).toMatchObject({ open: false, reason: 'hours' });
    });

    it('the website gets the table count of each area and the dish descriptions', async () => {
      const floor = { zones: [{ id: 'z1', name: 'Terrasse' }, { id: 'z2', name: 'Paillote' }], tables: [{ id: 'T1', zone: 'z1', seats: 4 }, { id: 'T2', zone: 'z1', seats: 2 }, { id: 'P1', zone: 'z2', seats: 8 }] };
      const carte = { ...TEST_CARTE, items: TEST_CARTE.items.map(i => (i.id === 'riz' ? { ...i, desc: 'Riz au gras' } : i)) };
      const s = await state(app, manager);
      expect((await post(app, manager, cs({ floor, carte }, { floor: s.revs.floor ?? null, carte: s.revs.carte }))).statusCode).toBe(200);
      const m = (await get('/api/online/menu')).json();
      expect(m.zones).toEqual({ Terrasse: 2, Paillote: 1 });
      expect(m.items.find((i: any) => i.id === 'riz').desc).toBe('Riz au gras');
      expect(m.items.find((i: any) => i.id === 'pils').desc).toBeUndefined();
    });

    it('an order waits at the till, priced from the menu', async () => {
      const r = await send({ lines: [{ ...pouletEntier, unit: 1 }], ...afi });
      expect(r.statusCode, r.body).toBe(200);
      const id = r.json().id;
      expect(id).toMatch(/^w[A-Za-z0-9_-]{22}$/);
      const a = (await state(app, manager)).data.inbox.find((x: any) => x.id === id);
      expect(a).toMatchObject({ kind: 'web', status: 'new', cust: { name: 'Afi', tel: '90123456', addr: 'Bè Kpota', landmark: '' } });
      expect(a.lines).toEqual([{ id: 'poulet', name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké · + Œuf', variant: 'Entier', note: '', dest: 'cuisine' }]);
      const log = await pool.query(`SELECT text FROM activity_log ORDER BY id DESC LIMIT 1`);
      expect(log.rows[0].text).toBe('Commande en ligne reçue · Afi');
    });

    it('refuses orders when paused or outside the hours', async () => {
      await post(app, till, cs({ online: { paused: true, by: 'Ama', at: 1 } }, { online: null }));
      let r = await send({ lines: [pouletEntier], ...afi });
      expect(r.statusCode).toBe(409);
      expect(r.json().error).toBe('Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard.');
      clock = at('2026-12-07T23:00:00Z');
      r = await send({ lines: [pouletEntier], ...afi });
      expect(r.statusCode).toBe(409);
      expect(r.json().error.startsWith('Fermé pour le moment.')).toBe(true);
    });

    it('needs a name, an address and an 8-digit phone', async () => {
      expect((await send({ lines: [pouletEntier], ...afi, name: ' ' })).statusCode).toBe(400);
      expect((await send({ lines: [pouletEntier], ...afi, addr: '' })).statusCode).toBe(400);
      expect((await send({ lines: [pouletEntier], ...afi, tel: '' })).statusCode).toBe(400);
      expect((await send({ lines: [pouletEntier], ...afi, tel: '9012' })).statusCode).toBe(400);
      expect((await send({ lines: [pouletEntier], ...afi, tel: '901234567' })).statusCode).toBe(400);
    });

    it('counts one phone written in different ways as the same number', async () => {
      for (const tel of ['90 12 34 56', '+228 90123456', '22890123456']) expect((await send({ lines: [pouletEntier], ...afi, tel })).statusCode).toBe(200);
      expect((await send({ lines: [pouletEntier], ...afi, tel: '90-12-34-56' })).statusCode).toBe(429);
    });

    it('at most a few online orders wait at the till at once, whatever phones and addresses send them', async () => {
      expect(MAX_WAITING).toBe(15);
      for (let i = 0; i < MAX_WAITING; i++) expect((await send({ lines: [pouletEntier], ...afi, tel: '9' + String(1000000 + i) })).statusCode).toBe(200);
      const r = await send({ lines: [pouletEntier], ...afi, tel: '97777777' });
      expect(r.statusCode).toBe(429);
      expect(r.json().error).toBe('Trop de commandes en attente pour le moment. Appelez-nous ou réessayez dans quelques minutes.');
    });

    it('a client cannot choose its own address with a forged X-Forwarded-For header', async () => {
      const a = await buildApp();
      a.get('/__ip', async req => ({ ip: req.ip }));
      await a.ready();
      const ip = async (h?: string) => (await a.inject({ url: '/__ip', remoteAddress: '172.17.0.1', ...(h ? { headers: { 'x-forwarded-for': h } } : {}) })).json().ip;
      // Apache adds the real address at the right end; what the client wrote before it is ignored
      expect(await ip('1.2.3.4, 9.9.9.9')).toBe('9.9.9.9');
      expect(await ip('9.9.9.9')).toBe('9.9.9.9');
      await a.close();
    });

    it('refuses what is not on sale, sold out, empty, or too much', async () => {
      const s = await state(app, manager);
      const carte = JSON.parse(JSON.stringify(TEST_CARTE));
      carte.items[2].active = false;
      await post(app, manager, cs({ carte, 'soldout:pils': { out: true, at: 1, by: 'Ama', station: 'bar', name: 'Pils' } }, { carte: s.revs.carte, 'soldout:pils': null }));
      expect((await send({ lines: [{ id: 'riz', qty: 1 }], ...afi })).statusCode).toBe(400);
      expect((await send({ lines: [{ id: 'pils', qty: 1, sel: { 0: [0] } }], ...afi })).json().error).toBe('Pils est épuisé pour ce soir.');
      expect((await send({ lines: [], ...afi })).statusCode).toBe(400);
      expect((await send({ lines: Array.from({ length: 31 }, () => pouletEntier), ...afi })).statusCode).toBe(400);
      expect((await send({ lines: [{ ...pouletEntier, qty: 0 }], ...afi })).statusCode).toBe(400);
    });

    it('status: a wrong or made-up id is not found and reveals nothing', async () => {
      await order1();
      for (const id of ['wAAAAAAAAAAAAAAAAAAAAAA', 'q123', '', 'w', 'x'.repeat(500)]) {
        const r = await get('/api/online/status?id=' + id);
        expect(r.statusCode).toBe(404);
        expect(r.body).not.toContain('Afi');
      }
      // a table's QR alert is not an online order
      await post(app, manager, cs({ 'alert:q123': { id: 'q123', kind: 'qr', table: 'E1', at: Date.now(), status: 'new', lines: [] } }, { 'alert:q123': null }));
      expect((await get('/api/online/status?id=q123')).statusCode).toBe(404);
    });

    it('status follows the order from the call to the delivery', async () => {
      const id = await order1();
      let st = await statusOf(id);
      expect(st.code).toBe(200);
      expect(st.json).toMatchObject({ status: 'waiting', fee: null, total: null, phone: '22 21 00 00', lines: [{ name: 'Poulet braisé', qty: 1, unit: 7800, detail: 'Entier · Attiéké · + Œuf', skipped: false }] });
      expect(st.body).not.toContain('90123456');
      expect(st.body).not.toContain('Bè Kpota');

      // the cashier accepts: one change makes the delivery order and confirms the alert
      let s = await state(app, till);
      const a = s.data.inbox.find((x: any) => x.id === id);
      const now = Date.now();
      const ln = { ...a.lines[0], uid: id + '-0', status: 'sent', round: 'r' + now, sentAt: now };
      const o = { w: 'ama', g: 1, at: now, ready: false, bill: null, kind: 'deliv', cust: a.cust, fee: 1000, web: id, lines: [ln] };
      let r = await post(app, till, cs({ 'order:L-001': o, ['alert:' + id]: { ...a, status: 'confirmed', by: 'Ama', order: 'L-001', fee: 1000, skip: [] } }, { 'order:L-001': null, ['alert:' + id]: s.revs['alert:' + id] }));
      expect(r.statusCode, r.body).toBe(200);
      st = await statusOf(id);
      expect(st.json).toMatchObject({ status: 'confirmed', fee: 1000, total: 8800 });
      expect(st.body).not.toContain('90123456');

      const step = async (next: object) => {
        s = await state(app, till);
        const res = await post(app, till, cs({ 'order:L-001': { ...s.data.orders['L-001'], ...next } }, { 'order:L-001': s.revs['order:L-001'] }));
        expect(res.statusCode, res.body).toBe(200);
      };
      await step({ lines: [{ ...ln, status: 'prep' }] });
      expect((await statusOf(id)).json.status).toBe('preparing');
      await step({ lines: [{ ...ln, status: 'ready' }] });
      expect((await statusOf(id)).json.status).toBe('ready');
      await step({ out: Date.now() });
      expect((await statusOf(id)).json.status).toBe('out');

      // the rider comes back: the till takes the money
      const sh = await post(app, till, cs({ shift: { closed: false, float: 0 } }, { shift: null })); expect(sh.statusCode, sh.body).toBe(200);
      s = await state(app, till);
      const pid = 'L-001-p1';
      r = await post(app, till, cs({ ['paid:' + pid]: { id: pid, src: 'L-001', w: 'ama', status: 'paid', recv: 10000, doc: 'ticket', lines: [] } }, { ['paid:' + pid]: null, 'order:L-001': s.revs['order:L-001'] }, { del: ['order:L-001'] }));
      expect(r.statusCode, r.body).toBe(200);
      st = await statusOf(id);
      expect(st.json).toMatchObject({ status: 'delivered', fee: 1000, total: 8800 });

      // the manager cancels the ticket (nobody was home)
      s = await state(app, manager);
      r = await post(app, manager, cs({ ['paid:' + pid]: { ...s.data.paid.find((p: any) => p.id === pid), status: 'cancelled', cancelReason: 'Personne' } }, { ['paid:' + pid]: s.revs['paid:' + pid] }));
      expect(r.statusCode, r.body).toBe(200);
      expect((await statusOf(id)).json.status).toBe('cancelled');
    });

    it('online orders stay 24 hours in the shared records, whatever their status', async () => {
      const web = (id: string, hours: number) => ({ id, kind: 'web', at: Date.now() - hours * 3600000, status: 'confirmed', lines: [], cust: { name: 'X', tel: '90000000', addr: 'Y', landmark: '' }, note: '' });
      await post(app, manager, cs({ 'alert:w7': web('w7', 7), 'alert:w25': web('w25', 25) }, { 'alert:w7': null, 'alert:w25': null }));
      await order1();
      const keys = (await pool.query(`SELECT key FROM entities WHERE key IN ('alert:w7', 'alert:w25')`)).rows.map(r => r.key);
      expect(keys).toEqual(['alert:w7']);
    });

    it('a line the kitchen marks unavailable shows as left out to the customer, before and after payment', async () => {
      const r0 = await send({ lines: [pouletEntier, { id: 'riz', qty: 1 }], ...afi });
      const id = r0.json().id;
      let s = await state(app, till);
      const a = s.data.inbox.find((x: any) => x.id === id);
      const now = Date.now();
      const lines = a.lines.map((l: any, i: number) => ({ ...l, uid: id + '-' + i, status: 'sent', round: 'r' + now, sentAt: now }));
      await post(app, till, cs({ 'order:L-001': { w: 'ama', g: 1, at: now, ready: false, bill: null, kind: 'deliv', cust: a.cust, fee: 500, web: id, lines }, ['alert:' + id]: { ...a, status: 'confirmed', by: 'Ama', order: 'L-001', fee: 500, skip: [] } }, { 'order:L-001': null, ['alert:' + id]: s.revs['alert:' + id] }));
      s = await state(app, manager);
      const o = s.data.orders['L-001'];
      const r = await post(app, manager, cs({ 'order:L-001': { ...o, lines: [o.lines[0], { ...o.lines[1], status: 'cancelled', unavail: true }] } }, { 'order:L-001': s.revs['order:L-001'] }));
      expect(r.statusCode, r.body).toBe(200);
      let st = (await get('/api/online/status?id=' + id)).json();
      expect(st.lines.map((l: any) => l.skipped)).toEqual([false, true]);
      expect(st.total).toBe(7800 + 500);
      // paid: the ticket has no line for the riz, which stays left out
      await post(app, till, cs({ shift: { closed: false, float: 0 } }, { shift: null }));
      s = await state(app, till);
      await post(app, till, cs({ 'paid:L-001-p1': { id: 'L-001-p1', src: 'L-001', w: 'ama', status: 'paid', recv: 9000, doc: 'ticket', lines: [] } }, { 'paid:L-001-p1': null, 'order:L-001': s.revs['order:L-001'] }, { del: ['order:L-001'] }));
      st = (await get('/api/online/status?id=' + id)).json();
      expect(st).toMatchObject({ status: 'delivered', total: 8300 });
      expect(st.lines.map((l: any) => l.skipped)).toEqual([false, true]);
    });

    it('status shows a refusal and the lines left out', async () => {
      const id = await order1(), id2 = await order1();
      let s = await state(app, till);
      const a = s.data.inbox.find((x: any) => x.id === id);
      await post(app, till, cs({ ['alert:' + id]: { ...a, status: 'refused', by: 'Ama' } }, { ['alert:' + id]: s.revs['alert:' + id] }));
      expect((await statusOf(id)).json).toMatchObject({ status: 'refused', fee: null, total: null, phone: '22 21 00 00' });
      // accepted, then the open order was removed at the till
      s = await state(app, till);
      const b = s.data.inbox.find((x: any) => x.id === id2);
      await post(app, till, cs({ ['alert:' + id2]: { ...b, status: 'confirmed', by: 'Ama', order: 'L-001', fee: 500, skip: [0] } }, { ['alert:' + id2]: s.revs['alert:' + id2] }));
      expect((await statusOf(id2)).json).toMatchObject({ status: 'cancelled', lines: [{ skipped: true }] });
    });
  });
});
