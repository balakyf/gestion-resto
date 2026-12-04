import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function webRoot(): string {
  if (process.env.WEB_ROOT) return path.resolve(process.env.WEB_ROOT);
  const here = path.dirname(fileURLToPath(import.meta.url));
  return here.includes(`${path.sep}dist${path.sep}`) ? path.resolve(here, '../../../web') : path.resolve(here, '../../web');
}

const pages: Record<string, string> = { '/': 'index.html', '/tablette': 'tablette.html', '/cuisine': 'cuisine.html', '/caisse': 'caisse.html', '/manager': 'manager.html' };

export async function webRoutes(app: FastifyInstance): Promise<void> {
  await app.register(fastifyStatic, { root: path.join(webRoot(), 'vendor'), prefix: '/vendor/', maxAge: '7d', immutable: false });
  await app.register(fastifyStatic, { root: webRoot(), index: false, cacheControl: false, decorateReply: false, allowedPath: p => !p.startsWith('/vendor/') });
  app.addHook('onSend', async (req, reply) => { if (!req.url.startsWith('/vendor/') && !req.url.startsWith('/api/')) reply.header('cache-control', 'no-cache'); });
  for (const [url, file] of Object.entries(pages)) app.get(url, (_req, reply) => reply.header('cache-control', 'no-cache').sendFile(file, webRoot()));
  app.get('/bar', (_req, reply) => reply.redirect('/cuisine?station=bar'));
}
