import type { FastifyInstance } from 'fastify';
import type { WebSocket } from 'ws';
import websocket from '@fastify/websocket';
import { COOKIE, userFromToken } from './auth.js';
import { onApplied, type Applied } from './changes.js';

const sockets = new Set<WebSocket>();

export function broadcast(msg: unknown): void {
  const data = JSON.stringify(msg);
  for (const ws of sockets) if (ws.readyState === 1) ws.send(data);
}

onApplied((a: Applied) => broadcast({ type: 'changes', set: a.set, del: a.del }));

export async function liveRoutes(app: FastifyInstance): Promise<void> {
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });
  app.get('/api/live', { websocket: true }, async (socket, req) => {
    const user = await userFromToken(req.cookies?.[COOKIE]);
    if (!user) { socket.close(4401, 'session'); return; }
    sockets.add(socket);
    socket.send(JSON.stringify({ type: 'hello' }));
    const ping = setInterval(() => { if (socket.readyState === 1) socket.ping(); }, 25000);
    socket.on('close', () => { clearInterval(ping); sockets.delete(socket); });
  });
}
