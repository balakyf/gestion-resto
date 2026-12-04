import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { authRoutes } from './auth.js';
import { changeRoutes } from './changes.js';
import { snapshotRoutes } from './snapshot.js';
import { liveRoutes } from './live.js';
import { webRoutes } from './web.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV === 'production', trustProxy: true });
  await app.register(cookie);
  authRoutes(app);
  changeRoutes(app);
  snapshotRoutes(app);
  await liveRoutes(app);
  await webRoutes(app);
  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
