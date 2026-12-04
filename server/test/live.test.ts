import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import WebSocket from 'ws';
import { pool } from '../src/db.js';
import { resetDb, mkStaff, login, cs, post, line, order } from './helpers.js';
import { buildApp } from '../src/app.js';

function open(url: string, cookie?: string): Promise<{ ws: WebSocket; msgs: any[]; closed: Promise<number> }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, cookie ? { headers: { cookie } } : {});
    const msgs: any[] = [];
    const closed = new Promise<number>(r => ws.on('close', code => r(code)));
    ws.on('message', d => msgs.push(JSON.parse(String(d))));
    ws.on('open', () => resolve({ ws, msgs, closed }));
    ws.on('error', reject);
  });
}
const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timeout'); await new Promise(r => setTimeout(r, 20)); } };

describe('live updates', () => {
  let app: FastifyInstance, url: string, waiter: string, kitchen: string;
  beforeEach(async () => {
    await resetDb();
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const a = app.server.address() as { port: number };
    url = `ws://127.0.0.1:${a.port}/api/live`;
    await mkStaff('kossi', ['tablette']); await mkStaff('ama', ['cuisine']);
    waiter = await login(app, 'kossi'); kitchen = await login(app, 'ama');
  });
  afterEach(async () => { await app.close(); });
  afterAll(async () => { await pool.end(); });

  it('every connected screen receives the change', async () => {
    const a = await open(url, waiter), b = await open(url, kitchen);
    await until(() => a.msgs.length > 0 && b.msgs.length > 0);
    expect(a.msgs[0]).toEqual({ type: 'hello' });
    await post(app, waiter, cs({ 'order:E1': order([line()]) }, { 'order:E1': null }));
    await until(() => b.msgs.length > 1 && a.msgs.length > 1);
    expect(b.msgs[1].type).toBe('changes');
    expect(b.msgs[1].set['order:E1'].rev).toBe(1);
    expect(b.msgs[1].set['order:E1'].value.lines).toHaveLength(1);
    expect(b.msgs[1].del).toEqual([]);
    a.ws.close(); b.ws.close();
  });

  it('salaries and phone numbers reach only the back-office', async () => {
    await mkStaff('selom', ['admin'], []);
    const manager = await login(app, 'selom');
    const a = await open(url, waiter), m = await open(url, manager);
    await until(() => a.msgs.length > 0 && m.msgs.length > 0);
    const st = await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: manager } });
    const k = st.json().data.staff.find((x: any) => x.id === 'kossi');
    expect((await post(app, manager, cs({ 'staff:kossi': { ...k, base: 65000, tel: '90 00 00 00' } }, { 'staff:kossi': st.json().revs['staff:kossi'] }))).statusCode).toBe(200);
    await until(() => a.msgs.some(x => x.type === 'changes') && m.msgs.some(x => x.type === 'changes'));
    const seen = (msgs: any[]) => msgs.find(x => x.type === 'changes').set['staff:kossi'].value;
    expect(seen(m.msgs)).toMatchObject({ base: 65000, tel: '90 00 00 00' });
    expect(seen(a.msgs).base).toBeUndefined();
    expect(seen(a.msgs).tel).toBeUndefined();
    const ws = (await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: waiter } })).json().data.staff.find((x: any) => x.id === 'kossi');
    expect(ws.base).toBeUndefined();
    expect(ws.tel).toBeUndefined();
    expect(ws.name).toBe('Kossi Test');
    a.ws.close(); m.ws.close();
  });

  it('the server pings every screen and drops one that stopped answering', async () => {
    await app.close();
    process.env.LIVE_PING_MS = '150';
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const u = `ws://127.0.0.1:${(app.server.address() as { port: number }).port}/api/live`;
    delete process.env.LIVE_PING_MS;
    const alive = await open(u, waiter);
    const dead = await new Promise<{ ws: WebSocket; closed: Promise<number> }>((resolve, reject) => {
      const ws = new WebSocket(u, { headers: { cookie: kitchen }, autoPong: false } as any);
      const closed = new Promise<number>(r => ws.on('close', code => r(code)));
      ws.on('open', () => resolve({ ws, closed })); ws.on('error', reject);
    });
    await until(() => alive.msgs.some(x => x.type === 'ping'));
    expect(await dead.closed).toBe(1006);
    expect(alive.ws.readyState).toBe(WebSocket.OPEN);
    alive.ws.close();
  });

  it('a screen whose account is suspended is disconnected at the next ping', async () => {
    await app.close();
    process.env.LIVE_PING_MS = '150';
    app = await buildApp();
    await app.listen({ port: 0, host: '127.0.0.1' });
    const u = `ws://127.0.0.1:${(app.server.address() as { port: number }).port}/api/live`;
    delete process.env.LIVE_PING_MS;
    const a = await open(u, waiter);
    await pool.query(`UPDATE staff SET status = 'suspended' WHERE id = 'kossi'`);
    expect(await a.closed).toBe(4401);
  });

  it('an idle database connection that breaks does not stop the server', () => {
    expect(pool.listenerCount('error')).toBeGreaterThan(0);
  });

  it('a socket without a session is closed with 4401', async () => {
    const c = await open(url);
    expect(await c.closed).toBe(4401);
  });
});
