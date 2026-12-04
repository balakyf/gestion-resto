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

  it('a socket without a session is closed with 4401', async () => {
    const c = await open(url);
    expect(await c.closed).toBe(4401);
  });
});
