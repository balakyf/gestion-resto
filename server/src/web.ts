import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** the built screens (client/dist, made by `npm run build` in client/) */
export function webRoot(): string {
  if (process.env.WEB_ROOT) return path.resolve(process.env.WEB_ROOT);
  const here = path.dirname(fileURLToPath(import.meta.url));
  return here.includes(`${path.sep}dist${path.sep}`) ? path.resolve(here, '../../../client/dist') : path.resolve(here, '../../client/dist');
}

// one page app: every screen's address serves the same index.html, which picks the screen from the path
const pages = ['/', '/apercu', '/equipe', '/tablette', '/cuisine', '/bar', '/caisse', '/manager', '/stock', '/qr'];

export async function webRoutes(app: FastifyInstance): Promise<void> {
  const root = webRoot();
  if (!existsSync(path.join(root, 'index.html'))) {
    app.log.warn(`screens not built: ${root}/index.html is missing (run npm run build in client/)`);
    for (const url of pages) app.get(url, (_req, reply) => reply.code(503).type('text/plain; charset=utf-8').send('Écrans non compilés : lancez « npm run build » dans client/.'));
    return;
  }
  // file names under /assets/ carry a hash of their content: they never change and are cached for a year
  await app.register(fastifyStatic, { root, index: false, wildcard: true, cacheControl: false });
  app.addHook('onSend', async (req, reply) => {
    if (req.url.startsWith('/api/')) return;
    reply.header('cache-control', req.url.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  });
  for (const url of pages) app.get(url, (_req, reply) => reply.sendFile('index.html', root));
}
