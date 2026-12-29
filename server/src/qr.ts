// Menu QR: the page a customer opens by scanning the code on the table. No account: the link carries the table
// and a key signed by the server, so a code works only for its own table and nobody can order for a table from
// a guessed address. The customer reads the menu, sends an order (a waiter confirms it before it goes to the
// kitchen and the bar), calls a waiter or asks for the bill, and follows the order's steps.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { pool } from './db.js';
import { requireUser } from './auth.js';
import { applyChangeset } from './changes.js';
import { HttpError, has } from './rules/types.js';
import { CUSTOMER } from './publicUser.js';
import { shortDrink } from './stockout.js';


let secret: string | null = null;
async function key(): Promise<string> {
  if (secret) return secret;
  await pool.query('INSERT INTO app_secrets(name, value) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', ['qr', randomBytes(32).toString('hex')]);
  secret = (await pool.query('SELECT value FROM app_secrets WHERE name = $1', ['qr'])).rows[0].value as string;
  return secret;
}
/** forgets the cached key (tests reset the database) */
export function resetQrKey(): void { secret = null; }

export async function tableKey(table: string): Promise<string> {
  return createHmac('sha256', await key()).update('table:' + table).digest('base64url').slice(0, 16);
}
export async function qrPath(table: string): Promise<string> {
  return '/qr?t=' + encodeURIComponent(table) + '&k=' + await tableKey(table);
}

export const bad = (m: string, status = 400): never => { throw new HttpError(status, m); };

type Choice = [string, number];
type Group = { label?: string; req?: boolean; multi?: boolean; variant?: boolean; choices?: Choice[] };
type Item = { id: string; name: string; cat: string; price: number; groups?: Group[]; active?: boolean; removed?: boolean; photo?: string; desc?: string };
type Carte = { cats: { id: string; name: string; dest?: string }[]; items: Item[] };

export async function read(k: string): Promise<any> {
  return (await pool.query('SELECT value FROM entities WHERE key = $1', [k])).rows[0]?.value;
}
export const onSale = (it: Item) => it && it.active !== false && !it.removed;

/** the table named by the link, if its key is right and it is still on the floor plan */
async function tableOf(q: { t?: unknown; k?: unknown }): Promise<{ id: string; zone: string }> {
  const t = typeof q.t === 'string' ? q.t.trim().slice(0, 40) : '';
  const k = typeof q.k === 'string' ? q.k : '';
  const want = t ? Buffer.from(await tableKey(t)) : null;
  if (!want || Buffer.byteLength(k) !== want.length || !timingSafeEqual(Buffer.from(k), want)) bad('Ce QR code n’est pas valide. Demandez à votre serveur.', 404);
  const floor = (await read('floor')) || {};
  const tb = (floor.tables || []).find((x: any) => x && String(x.id) === t);
  if (!tb) bad('Cette table n’existe plus. Demandez à votre serveur.', 404);
  const z = (floor.zones || []).find((x: any) => x && x.id === tb.zone);
  return { id: t, zone: z ? String(z.name || '') : '' };
}

async function waiterOf(table: string): Promise<string | null> {
  const o = await read('order:' + table);
  if (!o || !o.w) return null;
  const r = await pool.query('SELECT record FROM staff WHERE id = $1', [o.w]);
  return r.rows[0]?.record?.short || null;
}

/** a small fingerprint of a photo, so the page asks for it again only when it changed */
const photoTag = (p: string) => createHmac('sha1', 'photo').update(p).digest('hex').slice(0, 10);

/** the sold-out id of a supplement (a choice such as « Alloco »), from its name. Same as client/src/lib/soldout.ts. */
export const optKey = (name: string): string =>
  'opt~' + String(name || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** what is off sale right now: id → 0 when sold out, or the time it is ready again (« pas encore prêt ») */
export async function offSale(): Promise<Map<string, number>> {
  const now = Date.now(), out = new Map<string, number>();
  const r = await pool.query(`SELECT key, value->>'until' AS until FROM entities WHERE key LIKE 'soldout:%' AND (value->>'out')::boolean`);
  for (const x of r.rows) {
    const until = Number(x.until) || 0;
    if (!until || until > now) out.set(String(x.key).slice('soldout:'.length), until);
  }
  return out;
}

/** the menu a customer sees: items on sale (photos by reference), their categories, and what is sold out.
 * `soldout` holds item ids and supplement ids (`opt~name`); `soon` gives the time each « pas encore prêt » is back. */
export async function menuItems() {
  const carte: Carte = (await read('carte')) || { cats: [], items: [] };
  const off = await offSale();
  const soldout = [...off.keys()];
  const soon: Record<string, number> = {};
  for (const [id, until] of off) if (until) soon[id] = until;
  const items = (carte.items || []).filter(onSale).map(it => ({
    id: it.id, name: it.name, cat: it.cat, price: it.price, groups: (it.groups || []).map(g => ({ label: g.label || '', req: !!g.req, multi: !!g.multi, variant: !!g.variant, choices: g.choices || [] })),
    ...(it.photo ? { photo: photoTag(it.photo) } : {}),
    ...(typeof it.desc === 'string' && it.desc.trim() ? { desc: it.desc.trim().slice(0, 140) } : {}),
  }));
  const cats = (carte.cats || []).filter(c => items.some(i => i.cat === c.id)).map(c => ({ id: c.id, name: c.name, dest: c.dest === 'bar' ? 'bar' : 'cuisine' }));
  return { cats, items, soldout, soon };
}

export async function qrMenu(q: { t?: unknown; k?: unknown }) {
  const table = await tableOf(q);
  const settings = (await read('settings')) || {};
  const { cats, items, soldout, soon } = await menuItems();
  return { table: table.id, zone: table.zone, name: settings.name || 'Au Village', cats, items, soldout, soon, waiter: await waiterOf(table.id) };
}

/** the price, the detail and the size of one order line, from the choices the customer ticked (never from a price it sends) */
export function priced(it: Item, sel: Record<string, unknown>): { unit: number; detail: string; variant?: string } {
  const groups = it.groups || [];
  const picks: number[][] = groups.map((g, gi) => {
    const raw = sel && (sel as any)[gi];
    const list = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(Number);
    const n = (g.choices || []).length;
    const ok = [...new Set(list)].filter(i => Number.isInteger(i) && i >= 0 && i < n);
    if (ok.length !== list.length) bad('Choix invalide pour ' + it.name);
    if (!g.multi && ok.length > 1) bad('Un seul choix pour ' + (g.label || it.name));
    if (g.req && !ok.length) bad('Choisissez : ' + (g.label || '').toLowerCase() + ' (' + it.name + ')');
    return ok.sort((a, b) => a - b);
  });
  let unit = Number(it.price) || 0, variant: string | undefined;
  groups.forEach((g, gi) => { if (g.variant && picks[gi].length) { const c = g.choices![picks[gi][0]]; unit = Number(c[1]) || 0; variant = c[0]; } });
  const parts: string[] = [];
  groups.forEach((g, gi) => picks[gi].forEach(ci => { const c = g.choices![ci]; parts.push(c[0]); if (!g.variant) unit += Number(c[1]) || 0; }));
  return { unit, detail: parts.join(' · '), ...(variant !== undefined ? { variant } : {}) };
}

// ---------- limits: a page left open, or someone playing with the link, cannot flood the waiters ----------
const hits = new Map<string, number[]>();
export function tooMany(k: string, max: number, ms: number): boolean {
  const now = Date.now(), list = (hits.get(k) || []).filter(t => now - t < ms);
  if (list.length >= max) { hits.set(k, list); return true; }
  list.push(now); hits.set(k, list);
  if (hits.size > 5000) hits.clear();
  return false;
}
export function resetQrLimits(): void { hits.clear(); }

async function newAlerts(table: string, kind: string): Promise<number> {
  const r = await pool.query(`SELECT count(*)::int AS n FROM entities WHERE key LIKE 'alert:%' AND value->>'table' = $1 AND value->>'kind' = $2 AND value->>'status' = 'new'`, [table, kind]);
  return r.rows[0].n;
}

/** handled alerts older than 6 hours (and unanswered ones older than 12) leave the shared records with the next one.
 *  Online orders stay 24 hours whatever their status: the customer's status page reads them all evening. */
async function oldAlerts(): Promise<Record<string, number>> {
  const now = Date.now();
  const r = await pool.query(
    `SELECT key, rev FROM entities WHERE key LIKE 'alert:%' AND (value->>'at') ~ '^[0-9]+$'
       AND (CASE WHEN value->>'kind' = 'web' THEN (value->>'at')::bigint < $3
            ELSE ((value->>'status' <> 'new' AND (value->>'at')::bigint < $1) OR (value->>'at')::bigint < $2) END) LIMIT 40`,
    [now - 6 * 3600000, now - 12 * 3600000, now - 24 * 3600000]);
  return Object.fromEntries(r.rows.map((x: any) => [x.key, Number(x.rev)]));
}

export async function addAlert(alert: Record<string, unknown>, text: string, tid?: string, kind = 'qr'): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const old = await oldAlerts();
    const k = 'alert:' + alert.id;
    try {
      await applyChangeset(CUSTOMER, {
        id: 'qr-' + alert.id, base: { [k]: null, ...old }, set: { [k]: alert }, del: Object.keys(old),
        events: [{ kind, text, ...(tid ? { tid } : {}) }],
      });
      return;
    } catch (e) {
      // an old alert changed meanwhile: try once more without missing it
      if (e instanceof HttpError && e.status === 409 && attempt < 2) continue;
      throw e;
    }
  }
}

export const newId = (p: string) => p + Date.now().toString(36) + randomBytes(3).toString('hex');

export async function qrOrder(body: any, ip: string) {
  const table = await tableOf(body || {});
  if (tooMany('ip:' + ip, 20, 10 * 60000) || tooMany('t:' + table.id, 8, 10 * 60000)) bad('Trop de demandes : appelez un serveur.', 429);
  if (await newAlerts(table.id, 'qr') >= 3) bad('Vos commandes précédentes attendent votre serveur. Il arrive.', 429);
  const lines = await checkLines(body.lines);
  const name = String(body.name || '').trim().slice(0, 40);
  const id = newId('q');
  await addAlert({ id, kind: 'qr', table: table.id, at: Date.now(), status: 'new', name, lines }, 'Commande QR reçue · Table ' + table.id, table.id);
  return { id, lines, at: Date.now() };
}

export type OrderLine = { id: string; name: string; qty: number; unit: number; detail: string; variant?: string; note: string; dest: 'cuisine' | 'bar' };

/** the basket a customer sends, checked against the menu and priced from it */
export async function checkLines(input: unknown): Promise<OrderLine[]> {
  const carte: Carte = (await read('carte')) || { cats: [], items: [] };
  const raw: any[] = Array.isArray(input) ? input : [];
  if (!raw.length) bad('Votre panier est vide.');
  if (raw.length > 30) bad('Trop d’articles dans une commande : appelez un serveur.');
  const lines: OrderLine[] = [];
  const off = await offSale();
  const hhmm = (t: number) => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lome' });
  const stop = (name: string, id: string) => bad(off.get(id) ? name + ' n’est pas encore prêt (vers ' + hhmm(off.get(id)!) + ').' : name + ' est épuisé pour ce soir.');
  for (const l of raw) {
    const it = (carte.items || []).find(i => i.id === String(l?.id));
    if (!it || !onSale(it)) bad('Un article n’est plus à la carte. Rechargez la page.');
    if (off.has(it!.id)) stop(it!.name, it!.id);
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) bad('Quantité invalide pour ' + it!.name);
    const p = priced(it!, l.sel || {});
    // a supplement the kitchen took off sale (sizes set the price and are not supplements)
    (it!.groups || []).forEach((g, gi) => {
      if (g.variant) return;
      const raw = (l.sel || {})[gi], picks = (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).map(Number);
      for (const ci of picks) { const c = (g.choices || [])[ci]; if (c && off.has(optKey(c[0]))) stop(c[0], optKey(c[0])); }
    });
    const dest = (carte.cats || []).find(c => c.id === it!.cat)?.dest === 'bar' ? 'bar' : 'cuisine';
    lines.push({ id: it!.id, name: it!.name, qty, ...p, note: String(l?.note || '').trim().slice(0, 140), dest });
  }
  const short = await shortDrink(pool, lines);
  if (short) bad(short + '.');
  return lines;
}

export async function qrPing(body: any, ip: string) {
  const table = await tableOf(body || {});
  const kind = body.kind === 'bill' ? 'bill' : body.kind === 'call' ? 'call' : bad('Demande invalide');
  // a second tap while the waiter is on the way changes nothing
  if (await newAlerts(table.id, kind) > 0) return { ok: true, again: true };
  if (tooMany('ip:' + ip, 20, 10 * 60000) || tooMany('p:' + table.id, 6, 10 * 60000)) bad('Trop de demandes : un serveur arrive.', 429);
  const id = newId(kind === 'bill' ? 'b' : 'c');
  await addAlert({ id, kind, table: table.id, at: Date.now(), status: 'new', lines: [] },
    (kind === 'bill' ? 'Addition demandée' : 'Serveur appelé') + ' depuis le QR · Table ' + table.id, table.id);
  return { ok: true, again: false };
}

/** where the customer's own orders stand: sent, confirmed, in preparation, ready; and what was left out */
export async function qrStatus(q: { t?: unknown; k?: unknown; ids?: unknown }) {
  const table = await tableOf(q);
  const ids = (typeof q.ids === 'string' ? q.ids.split(',') : []).map(s => s.trim()).filter(s => /^q[0-9a-z]+$/.test(s)).slice(0, 10);
  const order = await read('order:' + table.id);
  const out = [];
  for (const id of ids) {
    const a = await read('alert:' + id);
    if (a && a.table !== table.id) continue;
    const lines = ((order && order.lines) || []).filter((l: any) => l && l.qr === id);
    const lineOf = (i: number) => { const l = lines.find((x: any) => x.uid === id + '-' + i); return l ? { status: l.status, unavail: !!l.unavail } : null; };
    const n = a ? (a.lines || []).length : 0;
    out.push({
      id, status: a ? a.status : lines.length ? 'confirmed' : 'gone', by: a?.by || null, skip: a?.skip || [],
      lines: Array.from({ length: n }, (_, i) => lineOf(i)),
    });
  }
  return { table: table.id, waiter: await waiterOf(table.id), open: !!order, orders: out };
}

/** the photo of a menu item, cached by the phone; the menu itself stays light for a 3G connection */
async function photo(req: FastifyRequest, reply: FastifyReply) {
  const id = String((req.params as any).id || '');
  const carte: Carte = (await read('carte')) || { cats: [], items: [] };
  const it = (carte.items || []).find(i => i.id === id);
  const m = it && onSale(it) && typeof it.photo === 'string' ? /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(it.photo) : null;
  if (!m) return reply.code(404).send({ error: 'Photo introuvable' });
  reply.header('cache-control', 'public, max-age=86400');
  return reply.type(m[1]).send(Buffer.from(m[2], 'base64'));
}

export function qrRoutes(app: FastifyInstance): void {
  const send = (fn: (req: FastifyRequest) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
    try { return await fn(req); } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  };
  app.get('/api/qr/menu', send(req => qrMenu(req.query as any)));
  app.get('/api/qr/status', send(req => qrStatus(req.query as any)));
  app.post('/api/qr/order', send(req => qrOrder(req.body, req.ip)));
  app.post('/api/qr/ping', send(req => qrPing(req.body, req.ip)));
  app.get('/api/qr/photo/:id', photo);
  // the back-office prints one code per table
  app.get('/api/qr/links', { preHandler: requireUser }, async (req, reply) => {
    if (!has(req.user!, 'admin')) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    const floor = (await read('floor')) || {};
    const zones = new Map<string, string>((floor.zones || []).map((z: any) => [z.id, z.name]));
    const links = [];
    for (const t of floor.tables || []) if (t && t.id) links.push({ table: String(t.id), zone: zones.get(t.zone) || '', path: await qrPath(String(t.id)) });
    return { links };
  });
}
