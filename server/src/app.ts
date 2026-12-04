import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { authRoutes } from './auth.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: process.env.NODE_ENV === 'production' });
  await app.register(cookie);
  authRoutes(app);
  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
