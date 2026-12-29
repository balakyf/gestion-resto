import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import { authRoutes } from './auth.js';
import { changeRoutes } from './changes.js';
import { snapshotRoutes } from './snapshot.js';
import { liveRoutes } from './live.js';
import { webRoutes } from './web.js';
import { stockRoutes } from './stock.js';
import { qrRoutes } from './qr.js';
import { onlineRoutes } from './online.js';
import { reportRoutes } from './reports.js';
import { timesRoutes } from './times.js';
import { expenseRoutes } from './expenses.js';
import { journalRoutes } from './journal.js';
import { tabletRoutes } from './tablet.js';
import { teamRoutes } from './team.js';
import { supplierRoutes } from './suppliers.js';
import { customerRoutes } from './customers.js';
import { lateSaleRoutes } from './lateSales.js';
import { pushRoutes } from './push.js';
import './events.js';
import { stockoutRoutes } from './stockout.js';
import { siteRoutes } from './site.js';

export async function buildApp(): Promise<FastifyInstance> {
  // trust only proxies on this machine or the Docker network (Apache): the client address is the one Apache adds,
  // never what the client wrote before it
  // the menu travels as one record with its photos (about 30 KB each), hence the 20 MB limit
  const app = Fastify({ logger: process.env.NODE_ENV === 'production', trustProxy: 'loopback, uniquelocal', bodyLimit: 20 * 1024 * 1024 });
  app.setErrorHandler((err: { statusCode?: number }, _req, reply) => {
    if (err.statusCode === 413) return reply.code(413).send({ error: 'Envoi trop volumineux : retirez ou réduisez des photos.' });
    return reply.send(err);
  });
  await app.register(cookie);
  // the session cookie is https-only: a browser that saw the site once over https stops opening it with http://,
  // where it could not sign in (browsers ignore this header on a plain http answer)
  if (process.env.COOKIE_SECURE === '1') app.addHook('onRequest', async (_req, reply) => { reply.header('strict-transport-security', 'max-age=31536000'); });
  authRoutes(app);
  changeRoutes(app);
  snapshotRoutes(app);
  stockRoutes(app);
  stockoutRoutes(app);
  qrRoutes(app);
  onlineRoutes(app);
  siteRoutes(app);
  reportRoutes(app);
  timesRoutes(app);
  expenseRoutes(app);
  journalRoutes(app);
  tabletRoutes(app);
  teamRoutes(app);
  supplierRoutes(app);
  customerRoutes(app);
  lateSaleRoutes(app);
  pushRoutes(app);
  await liveRoutes(app);
  await webRoutes(app);
  app.get('/api/health', async () => ({ ok: true }));
  return app;
}
