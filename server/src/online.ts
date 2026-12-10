// Online delivery orders: the customer page on the main address. No account. The customer sends a basket with a
// name, a phone and an address; the order waits at the till as an alert of kind 'web' until the cashier has called
// the customer and accepted it. Ordering is open inside the opening hours (back-office) and when the till has not
// paused it.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { pool } from './db.js';
import { HttpError } from './rules/types.js';
import { telDigits } from './customers.js';
import { addAlert, bad, checkLines, menuItems, read, tooMany, type OrderLine } from './qr.js';

export type Hours = { from: string; to: string; days: number[] };
export const DEFAULT_HOURS: Hours = { from: '11:00', to: '22:30', days: [0, 1, 2, 3, 4, 5, 6] };

const minutes = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

const DAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const lome = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lome', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** the weekday (0 = Sunday) and the minute of the day in Lomé */
function clock(now: Date): { day: number; min: number } {
  const p = Object.fromEntries(lome.formatToParts(now).map(x => [x.type, x.value]));
  return { day: DAYS[p.weekday] ?? 0, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** inside the opening hours? A closing time before the opening time closes after midnight: the hours after
 *  midnight belong to the day the evening started on. */
export function inHours(h: Hours | undefined, now: Date): boolean {
  const from = minutes(h?.from ?? '') ?? minutes(DEFAULT_HOURS.from)!;
  const to = minutes(h?.to ?? '') ?? minutes(DEFAULT_HOURS.to)!;
  const days = Array.isArray(h?.days) ? h!.days : DEFAULT_HOURS.days;
  const { day, min } = clock(now);
  if (from === to) return false;
  if (from < to) return days.includes(day) && min >= from && min < to;
  if (min >= from) return days.includes(day);
  return min < to && days.includes((day + 6) % 7);
}

/** open = inside the hours and not paused at the till */
export async function onlineState(now: Date = new Date()): Promise<{ open: boolean; reason: 'hours' | 'paused' | null; hours: Hours }> {
  const settings = (await read('settings')) || {};
  const saved = settings.online;
  const hours: Hours = saved && typeof saved === 'object'
    ? { from: String(saved.from || DEFAULT_HOURS.from), to: String(saved.to || DEFAULT_HOURS.to), days: Array.isArray(saved.days) ? saved.days.map(Number) : DEFAULT_HOURS.days }
    : DEFAULT_HOURS;
  if (!inHours(hours, now)) return { open: false, reason: 'hours', hours };
  const sw = await read('online');
  if (sw && sw.paused) return { open: false, reason: 'paused', hours };
  return { open: true, reason: null, hours };
}

export const PAUSED_MSG = 'Nous ne prenons plus de commandes en ligne pour le moment. Réessayez un peu plus tard.';
export const closedMsg = (h: Hours) => 'Fermé pour le moment. Commandes en ligne de ' + h.from + ' à ' + h.to + '.';

/** an online order as it waits at the till: an alert of kind 'web' */
export type WebAlert = {
  id: string; kind: 'web'; at: number; status: 'new' | 'confirmed' | 'refused'; lines: OrderLine[];
  cust: { name: string; tel: string; addr: string; landmark: string }; note: string;
  by?: string; order?: string; skip?: number[]; fee?: number;
};

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

export async function onlineMenu(now: Date) {
  const settings = (await read('settings')) || {};
  const { cats, items, soldout, soon } = await menuItems();
  const { open, reason, hours } = await onlineState(now);
  // the website shows how many tables each area has: floor tables counted per zone name
  const floor = (await read('floor')) || {};
  const zones: Record<string, number> = {};
  for (const z of Array.isArray(floor.zones) ? floor.zones : []) {
    const n = (Array.isArray(floor.tables) ? floor.tables : []).filter((t: any) => t && t.zone === z.id).length;
    if (z && z.name && n) zones[z.name] = (zones[z.name] || 0) + n;
  }
  return { name: settings.name || 'Au Village', phone: String(settings.phone || ''), cats, items, soldout, soon, open, reason, hours, zones };
}

/** online orders waiting for the cashier's call, all phones together: a flood can never bury the till */
export const MAX_WAITING = 15;
async function waitingAll(): Promise<number> {
  const r = await pool.query(`SELECT count(*)::int AS n FROM entities WHERE key LIKE 'alert:%' AND value->>'kind' = 'web' AND value->>'status' = 'new'`);
  return r.rows[0].n;
}

async function waitingFor(tel: string): Promise<number> {
  const r = await pool.query(`SELECT count(*)::int AS n FROM entities WHERE key LIKE 'alert:%' AND value->>'kind' = 'web' AND value->>'status' = 'new' AND value->'cust'->>'tel' = $1`, [tel]);
  return r.rows[0].n;
}

export async function onlineOrder(body: any, ip: string, now: Date) {
  const b = body && typeof body === 'object' ? body : {};
  const st = await onlineState(now);
  if (!st.open) bad(st.reason === 'paused' ? PAUSED_MSG : closedMsg(st.hours), 409);
  if (await waitingAll() >= MAX_WAITING) bad('Trop de commandes en attente pour le moment. Appelez-nous ou réessayez dans quelques minutes.', 429);
  if (tooMany('ip:' + ip, 20, 10 * 60000)) bad('Trop de demandes. Réessayez dans quelques minutes.', 429);
  const name = text(b.name, 40), addr = text(b.addr, 120), landmark = text(b.landmark, 120), note = text(b.note, 300);
  if (!name) bad('Indiquez votre nom.');
  const tel = telDigits(b.tel);
  if (!/^\d{8}$/.test(tel)) bad('Indiquez un numéro de téléphone à 8 chiffres.');
  if (!addr) bad('Indiquez votre quartier et votre rue.');
  if (await waitingFor(tel) >= 3 || tooMany('tel:' + tel, 6, 60 * 60000)) bad('Vos commandes précédentes attendent notre appel. Nous vous appelons très vite.', 429);
  const lines = await checkLines(b.lines);
  const id = 'w' + randomBytes(16).toString('base64url');
  const alert: WebAlert = { id, kind: 'web', at: Date.now(), status: 'new', lines, cust: { name, tel, addr, landmark }, note };
  await addAlert(alert, 'Commande en ligne reçue · ' + name, undefined, 'web');
  return { id };
}

type Status = 'waiting' | 'refused' | 'confirmed' | 'preparing' | 'ready' | 'out' | 'delivered' | 'cancelled';

/** where an online order stands. The id is the customer's secret: a wrong one is simply not found. Nothing
 *  about the customer (phone, address) goes back out. */
export async function onlineStatus(q: { id?: unknown }) {
  const id = typeof q.id === 'string' ? q.id : '';
  const notFound = () => bad('Commande introuvable.', 404);
  if (!/^w[A-Za-z0-9_-]{22}$/.test(id)) notFound();
  const a = await read('alert:' + id) as WebAlert | undefined;
  if (!a || a.kind !== 'web') notFound();
  const settings = (await read('settings')) || {};
  const skip = new Set(Array.isArray(a!.skip) ? a!.skip : []);
  const fee = typeof a!.fee === 'number' ? a!.fee : null;
  // `live`: the uids still on the order or the ticket. A line left out at the till, or cancelled since (the kitchen
  // marked it unavailable), shows as left out. A line split onto another bill keeps its uid as a prefix (uid~x).
  const out = (status: Status, total: number | null, live?: string[]) => {
    const kept = (i: number) => !skip.has(i) && (!live || live.some(u => u === id + '-' + i || u.startsWith(id + '-' + i + '~')));
    const lines = (a!.lines || []).map((l, i) => ({ name: l.name, qty: l.qty, unit: l.unit, detail: l.detail, skipped: !kept(i) }));
    return { status, fee: status === 'waiting' || status === 'refused' ? null : fee, total, lines, phone: String(settings.phone || '') };
  };
  if (a!.status === 'new') return out('waiting', null);
  if (a!.status !== 'confirmed') return out('refused', null);
  const o = (await pool.query(`SELECT value FROM entities WHERE key LIKE 'order:%' AND value->>'web' = $1 LIMIT 1`, [id])).rows[0]?.value;
  if (o) {
    const kept = (o.lines || []).filter((l: any) => l && l.status !== 'draft' && l.status !== 'cancelled');
    // the same sum as the bill (billOf in rules/money.ts, not imported: it would load the rules before they exist)
    const total = Math.max(0, kept.reduce((t: number, l: any) => t + (Number(l.qty) || 0) * Math.round(Number(l.unit) || 0), 0) + Math.round(Number(o.fee) || 0) - Math.round(Number(o.discount?.amount) || 0));
    const live = kept.map((l: any) => String(l.uid));
    if (!kept.length) return out('cancelled', null, live);
    if (o.out) return out('out', total, live);
    if (kept.every((l: any) => l.status === 'ready' || l.status === 'served')) return out('ready', total, live);
    if (kept.some((l: any) => l.status === 'prep' || l.status === 'ready' || l.status === 'served')) return out('preparing', total, live);
    return out('confirmed', total, live);
  }
  const p = (await pool.query(
    `SELECT record, status FROM payments WHERE (record->>'paidAt')::bigint > $2
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(record->'lines') l WHERE left(l->>'uid', length($1)) = $1)
     ORDER BY paid_at DESC LIMIT 1`, [id + '-', Date.now() - 24 * 3600000])).rows[0];
  if (p && p.status === 'paid') return out('delivered', Number(p.record.total) || 0, (p.record.lines || []).map((l: any) => String(l.uid || '')));
  return out('cancelled', null);
}

export function onlineRoutes(app: FastifyInstance, opts: { now?: () => Date } = {}): void {
  const now = opts.now || (() => new Date());
  const send = (fn: (req: FastifyRequest) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
    try { return await fn(req); } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  };
  app.get('/api/online/menu', send(() => onlineMenu(now())));
  app.post('/api/online/order', send(req => onlineOrder(req.body, req.ip, now())));
  app.get('/api/online/status', send(req => onlineStatus(req.query as any)));
}
