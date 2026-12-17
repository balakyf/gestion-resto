import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import websocket from '@fastify/websocket';
import { COOKIE, userFromToken, forViewer, type User, type StaffRecord } from './auth.js';
import { onApplied, type Applied } from './changes.js';
import { onStockChange } from './stock.js';
import { onTabsChange, paidForViewer } from './tabs.js';

type Conn = { user: User; alive: boolean; token: string };
const sockets = new Map<WebSocket, Conn>();

export function broadcast(msg: unknown): void {
  const data = JSON.stringify(msg);
  for (const ws of sockets.keys()) if (ws.readyState === 1) ws.send(data);
}

/** staff records are trimmed for screens that are not the back-office */
function changesFor(a: Applied, user: User) {
  const set: Applied['set'] = {};
  // customers' names and numbers only go to the back-office and the till
  const clients = user.access.includes('admin') || user.access.includes('caisse');
  for (const [k, v] of Object.entries(a.set)) {
    if (!clients && (k.startsWith('client:') || k.startsWith('tabpay:'))) continue;
    set[k] = k.startsWith('staff:') && v ? { ...v, value: forViewer(v.value as StaffRecord, user) }
      : k.startsWith('paid:') && v ? { ...v, value: paidForViewer(v.value as Record<string, unknown>, clients) } : v;
  }
  return { type: 'changes', set, del: clients ? a.del : a.del.filter(k => !k.startsWith('client:') && !k.startsWith('tabpay:')) };
}

onApplied((a: Applied) => {
  const cache = new Map<string, string>();
  for (const [ws, c] of sockets) {
    if (ws.readyState !== 1) continue;
    const kind = c.user.access.includes('admin') ? 'admin' : c.user.access.includes('caisse') ? 'caisse' : 'other';
    if (!cache.has(kind)) cache.set(kind, JSON.stringify(changesFor(a, c.user)));
    ws.send(cache.get(kind)!);
  }
});

// stock screens reload what they show; other screens ignore the message
onStockChange(() => broadcast({ type: 'stock' }));
onTabsChange(() => broadcast({ type: 'tabs' }));

export async function liveRoutes(app: FastifyInstance): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  // every PING_MS: a screen that did not answer the last ping is dropped (its network is gone);
  // the others get a ping frame and a {type:'ping'} message, so a screen that hears nothing for long reconnects
  const PING_MS = Number(process.env.LIVE_PING_MS) || 20000;
  const timer = setInterval(() => {
    for (const [ws, c] of sockets) {
      if (!c.alive) { ws.terminate(); sockets.delete(ws); continue; }
      c.alive = false;
      try { ws.ping(); ws.send('{"type":"ping"}'); } catch { /* closing */ }
      // a suspended account or ended session stops receiving updates; changed rights apply at once
      userFromToken(c.token).then(u => { if (!u) { sockets.delete(ws); ws.close(4401, 'session'); } else c.user = u; }).catch(() => {});
    }
  }, PING_MS);
  app.addHook('onClose', async () => { clearInterval(timer); });
  app.get('/api/live', { websocket: true }, async (socket, req) => {
    const token = req.cookies?.[COOKIE] || '';
    const user = await userFromToken(token);
    if (!user) { socket.close(4401, 'session'); return; }
    const conn: Conn = { user, alive: true, token };
    sockets.set(socket, conn);
    socket.on('pong', () => { conn.alive = true; });
    socket.on('close', () => { sockets.delete(socket); });
    socket.send(JSON.stringify({ type: 'hello' }));
  });
}
