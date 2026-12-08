// Phone notifications for waiters (web push). They reach a phone even when its screen is locked.
// Sent when a table calls, asks for the bill or orders by QR, when an item is unavailable,
// and when a waiter's dishes or drinks are ready. The phone shows them with client/public/sw.js.
// Who gets one follows the tablet's own rule (alertForMe in client/src/screens/tablet/Tablet.tsx):
// the table's waiter, or every waiter on duty while the table is free.
import type { FastifyInstance } from 'fastify';
import webpush from 'web-push';
import { pool } from './db.js';
import { COOKIE, requireUser } from './auth.js';
import { onApplied, type Applied } from './applied.js';

/** to: the staff id it is for, or null for every waiter on duty */
export type Notice = { to: string | null; title: string; body: string; tag: string };

type Line = { uid?: unknown; status?: unknown; dest?: unknown; name?: unknown; qty?: unknown };
type Order = { w?: string | null; kind?: string; lines?: Line[] } | null | undefined;

const where = (tid: string, o: Order) => (o?.kind === 'take' ? 'À emporter ' : o?.kind === 'deliv' ? 'Livraison ' : 'Table ') + tid;
const done = (s: unknown) => s === 'ready' || s === 'served';
/** a line split between two bills is « <uid of the line it came from>~<suffix> » */
const parentOf = (uid: string) => (uid.includes('~') ? uid.slice(0, uid.lastIndexOf('~')) : '');
const names = (ls: Line[]) => ls.map(l => (Number(l.qty) || 1) + ' × ' + String(l.name || '')).join(', ');

/**
 * What a committed change should ring on the waiters' phones. orderOf reads a table's order
 * when the change itself does not carry it. A change written outside a changeset (no prev) rings nothing.
 */
export async function noticesOf(a: Applied, orderOf: (tid: string) => Promise<Order>): Promise<Notice[]> {
  if (!a.prev) return [];
  const prev = a.prev;
  const out: Notice[] = [];
  const order = async (tid: string): Promise<Order> => ('order:' + tid in a.set ? a.set['order:' + tid].value as Order : orderOf(tid));

  for (const [k, v] of Object.entries(a.set)) {
    if (!k.startsWith('alert:') || prev[k]) continue;
    const x = v.value as any;
    if (!x || x.status !== 'new' || x.kind === 'web') continue; // online orders belong to the till
    const table = String(x.table || '');
    const waiter = (await order(table))?.w || null;
    if (x.kind === 'unavail') {
      const station = x.station === 'bar' ? 'Bar' : 'Cuisine';
      out.push({ to: x.to || waiter, title: station + ' : article indisponible', body: names(x.lines || []) + ' · Table ' + table, tag: k });
    } else if (x.kind === 'qr') out.push({ to: waiter, title: 'Nouvelle commande QR', body: 'Table ' + table + (x.name ? ' · ' + x.name : ''), tag: k });
    else if (x.kind === 'bill') out.push({ to: waiter, title: 'Addition demandée', body: 'Table ' + table + ' demande l’addition', tag: k });
    else if (x.kind === 'call') out.push({ to: waiter, title: 'Un client vous appelle', body: 'Table ' + table + ' appelle un serveur', tag: k });
  }

  // lines that just became ready; a line moved to another bill keeps its status and rings nothing new
  const before = new Map<string, unknown>();
  for (const [k, v] of Object.entries(prev)) if (k.startsWith('order:')) for (const l of ((v as Order)?.lines || [])) if (l) before.set(String(l.uid), l.status);
  for (const [k, v] of Object.entries(a.set)) {
    if (!k.startsWith('order:')) continue;
    const o = v.value as Order;
    if (!o || !o.w) continue;
    const fresh = (o.lines || []).filter(l => l && l.status === 'ready' && !done(before.get(String(l.uid))) && !done(before.get(parentOf(String(l.uid)))));
    if (!fresh.length) continue;
    const bar = fresh.some(l => l.dest === 'bar'), kitchen = fresh.some(l => l.dest !== 'bar');
    const title = bar && kitchen ? 'Plats et boissons prêts' : bar ? 'Boissons prêtes au bar' : 'Plats prêts en cuisine';
    out.push({ to: o.w, title, body: where(k.slice('order:'.length), o) + ' · ' + names(fresh), tag: 'ready:' + k });
  }
  return out;
}

// ---------- keys and sending ----------

let keys: Promise<{ pub: string; priv: string }> | null = null;
/** the server's key pair: from the environment, or made once and kept in the database */
export function vapidKeys(): Promise<{ pub: string; priv: string }> {
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) return Promise.resolve({ pub: process.env.VAPID_PUBLIC_KEY, priv: process.env.VAPID_PRIVATE_KEY });
  keys ||= (async () => {
    const k = webpush.generateVAPIDKeys();
    await pool.query('INSERT INTO push_keys(id, public_key, private_key) VALUES (1,$1,$2) ON CONFLICT (id) DO NOTHING', [k.publicKey, k.privateKey]);
    const r = await pool.query('SELECT public_key, private_key FROM push_keys WHERE id = 1');
    return { pub: r.rows[0].public_key, priv: r.rows[0].private_key };
  })().catch(e => { keys = null; throw e; });
  return keys;
}

type Sub = { endpoint: string; keys: { p256dh: string; auth: string } };
/** sends one message to one phone; throws an error with statusCode when the push service refuses it */
export type Sender = (sub: Sub, payload: string, origin: string) => Promise<void>;
const realSender: Sender = async (sub, payload, origin) => {
  const k = await vapidKeys();
  await webpush.sendNotification(sub, payload, { TTL: 300, urgency: 'high', vapidDetails: { subject: origin, publicKey: k.pub, privateKey: k.priv } });
};
let sender: Sender = realSender;
/** tests replace the push service; no argument puts the real one back */
export function setSender(f?: Sender): void { sender = f || realSender; }

type Row = { endpoint: string; keys: Sub['keys']; origin: string; staff_id: string; on_duty: boolean };

/** the phones a notice goes to: its waiter's, or for a free table every waiter clocked in (every waiter if nobody is) */
export function recipients(n: Notice, rows: Row[]): Row[] {
  if (n.to) return rows.filter(r => r.staff_id === n.to);
  const duty = rows.filter(r => r.on_duty);
  return duty.length ? duty : rows;
}

export async function deliver(notices: Notice[]): Promise<void> {
  if (!notices.length) return;
  const r = await pool.query(
    `SELECT p.endpoint, p.keys, p.origin, p.staff_id, (k.staff_id IS NOT NULL) AS on_duty
       FROM push_subs p JOIN staff s ON s.id = p.staff_id
       LEFT JOIN LATERAL (SELECT c.staff_id FROM team_clock c WHERE c.staff_id = p.staff_id AND c.out_at IS NULL AND c.in_at > now() - interval '20 hours' LIMIT 1) k ON true
      WHERE s.status = 'active' AND s.record->'access' ? 'tablette'`);
  const rows = r.rows as Row[];
  if (!rows.length) return;
  const sends: Promise<void>[] = [];
  for (const n of notices) {
    const payload = JSON.stringify({ title: n.title, body: n.body, tag: n.tag, url: '/tablette' });
    for (const row of recipients(n, rows)) sends.push(sendOne(row, payload));
  }
  await Promise.all(sends);
}

async function sendOne(row: Row, payload: string): Promise<void> {
  try {
    await sender({ endpoint: row.endpoint, keys: row.keys }, payload, row.origin);
  } catch (e: any) {
    // the phone uninstalled the app or turned notifications off: forget it
    if (e && (e.statusCode === 404 || e.statusCode === 410)) await pool.query('DELETE FROM push_subs WHERE endpoint = $1', [row.endpoint]);
    else console.error('push failed:', e?.statusCode || '', e?.body || e?.message || e);
  }
}

const readOrder = async (tid: string): Promise<Order> => (await pool.query(`SELECT value FROM entities WHERE key = $1`, ['order:' + tid])).rows[0]?.value || null;

onApplied(a => {
  if (!a.prev) return;
  // cheap test first: most changes ring nothing and must not touch the database
  const maybe = Object.keys(a.set).some(k => (k.startsWith('alert:') && !a.prev![k]) || k.startsWith('order:'));
  if (!maybe) return;
  void noticesOf(a, readOrder).then(deliver).catch(e => console.error('push:', e?.message || e));
});

// ---------- routes ----------

/** only the browsers' own push services: the server never posts to any other address */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'push.services.mozilla.com', 'push.apple.com', 'notify.windows.com'];
export function okEndpoint(s: unknown): boolean {
  if (typeof s !== 'string' || s.length > 1000) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(h => u.hostname === h || u.hostname.endsWith('.' + h));
  } catch { return false; }
}
const okKey = (s: unknown) => typeof s === 'string' && s.length > 0 && s.length <= 200 && /^[A-Za-z0-9_\-=]+$/.test(s);

export function pushRoutes(app: FastifyInstance): void {
  app.get('/api/push/key', { preHandler: requireUser }, async () => ({ key: (await vapidKeys()).pub }));

  // this phone wants notifications for the person signed in on it
  app.post('/api/push/sub', { preHandler: requireUser }, async (req, reply) => {
    const b = (req.body || {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    if (!okEndpoint(b.endpoint) || !okKey(b.keys?.p256dh) || !okKey(b.keys?.auth)) return reply.code(400).send({ error: 'Abonnement invalide' });
    const origin = req.protocol + '://' + req.hostname;
    await pool.query(
      `INSERT INTO push_subs(endpoint, token, staff_id, keys, origin) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (endpoint) DO UPDATE SET token = EXCLUDED.token, staff_id = EXCLUDED.staff_id, keys = EXCLUDED.keys, origin = EXCLUDED.origin, created_at = now()`,
      [b.endpoint, req.cookies[COOKIE], req.user!.id, JSON.stringify({ p256dh: b.keys!.p256dh, auth: b.keys!.auth }), origin]);
    return { ok: true };
  });

  app.post('/api/push/unsub', { preHandler: requireUser }, async req => {
    const b = (req.body || {}) as { endpoint?: unknown };
    await pool.query('DELETE FROM push_subs WHERE endpoint = $1 AND staff_id = $2', [String(b.endpoint || ''), req.user!.id]);
    return { ok: true };
  });

  // « Tester » on the profile: one notification to this person's phones
  app.post('/api/push/test', { preHandler: requireUser }, async req => {
    const n = await pool.query('SELECT count(*)::int AS n FROM push_subs WHERE staff_id = $1', [req.user!.id]);
    await deliver([{ to: req.user!.id, title: 'Au Village', body: 'Les notifications fonctionnent sur ce téléphone.', tag: 'test' }]);
    return { ok: true, phones: n.rows[0].n };
  });
}
