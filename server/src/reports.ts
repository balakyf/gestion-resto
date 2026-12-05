// Sales reports for the back-office: revenue per day, sales by category and by item, and the profit and loss
// statement. A business day runs from 05:00 to 05:00 (Africa/Lome), so a night service that ends after midnight
// stays on the day it started.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool } from './db.js';
import { requireUser, type User } from './auth.js';
import { has } from './rules/types.js';
import { expenseTotals } from './expenses.js';

export const REPORT_TZ = process.env.REPORT_TZ || process.env.TZ || 'Africa/Lome';
/** hour at which a business day starts */
export const DAY_START = 5;
const MAX_DAYS = 400;

/** the back-office, or anyone given « Voir ventes et rapports » */
export const canSeeReports = (u: User) => has(u, 'admin') || u.perms.includes('rapports');

const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/** today's business day in the restaurant's time zone */
export async function businessToday(): Promise<string> {
  const r = await pool.query(`SELECT to_char((now() AT TIME ZONE $1) - make_interval(hours => $2), 'YYYY-MM-DD') AS d`, [REPORT_TZ, DAY_START]);
  return r.rows[0].d;
}

export type Range = { from: string; to: string };

export async function parseRange(q: { from?: unknown; to?: unknown }): Promise<Range | string> {
  const today = await businessToday();
  const from = isDay(q.from) ? q.from : today, to = isDay(q.to) ? q.to : from;
  if (to < from) return 'La date de fin est avant la date de début.';
  if ((Date.parse(to) - Date.parse(from)) / 86400000 + 1 > MAX_DAYS) return 'Choisissez une période de ' + MAX_DAYS + ' jours au plus.';
  return { from, to };
}

/** SQL bounds of a range: [$start, $end) as timestamptz, and the business day of a timestamp column */
const START = `(($1::date + make_interval(hours => $3)) AT TIME ZONE $4)`;
const END = `((($2::date + 1) + make_interval(hours => $3)) AT TIME ZONE $4)`;
const dayOf = (col: string) => `to_char((${col} AT TIME ZONE $4) - make_interval(hours => $3), 'YYYY-MM-DD')`;
const args = (r: Range) => [r.from, r.to, DAY_START, REPORT_TZ];

type Cat = { id: string; name: string; dest: string };
type Item = { id: string; name: string; cat: string };

export type DayRow = { day: string; cui: number; bar: number; disc: number; net: number; tickets: number; covers: number };

export async function salesReport(range: Range) {
  const a = args(range);
  const carte = (await pool.query(`SELECT value FROM entities WHERE key = 'carte'`)).rows[0]?.value || { cats: [], items: [] };
  const cats: Cat[] = Array.isArray(carte.cats) ? carte.cats : [];
  const items: Item[] = Array.isArray(carte.items) ? carte.items : [];
  const itemById = new Map(items.map(i => [String(i.id), i]));
  const catById = new Map(cats.map(c => [String(c.id), c]));

  // one row per ticket: its lines' total per station, what it was billed and how
  const tickets = await pool.query(`
    SELECT ${dayOf('p.paid_at')} AS day, p.total,
      COALESCE((p.record->>'g')::numeric, 0)::int AS covers,
      COALESCE(p.record->>'method', 'cash') AS method,
      COALESCE((SELECT SUM((l->>'qty')::numeric * (l->>'unit')::numeric) FROM jsonb_array_elements(p.record->'lines') l WHERE COALESCE(l->>'dest','cuisine') <> 'bar'), 0)::bigint AS cui,
      COALESCE((SELECT SUM((l->>'qty')::numeric * (l->>'unit')::numeric) FROM jsonb_array_elements(p.record->'lines') l WHERE l->>'dest' = 'bar'), 0)::bigint AS bar
    FROM payments p WHERE p.status = 'paid' AND p.paid_at >= ${START} AND p.paid_at < ${END}`, a);

  const days = new Map<string, DayRow>();
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) days.set(d, { day: d, cui: 0, bar: 0, disc: 0, net: 0, tickets: 0, covers: 0 });
  const methods: Record<string, number> = {};
  for (const t of tickets.rows) {
    const row = days.get(t.day);
    if (!row) continue;
    const cui = Number(t.cui), bar = Number(t.bar), total = Number(t.total);
    row.cui += cui; row.bar += bar; row.net += total; row.disc += Math.max(0, cui + bar - total);
    row.tickets += 1; row.covers += Number(t.covers) || 0;
    methods[t.method] = (methods[t.method] || 0) + total;
  }

  // every line sold, by menu item
  const lines = await pool.query(`
    SELECT COALESCE(l->>'id', '') AS id, l->>'name' AS name, COALESCE(l->>'dest', 'cuisine') AS dest,
      SUM((l->>'qty')::numeric)::float AS qty, SUM((l->>'qty')::numeric * (l->>'unit')::numeric)::bigint AS amount
    FROM payments p, jsonb_array_elements(p.record->'lines') l
    WHERE p.status = 'paid' AND p.paid_at >= ${START} AND p.paid_at < ${END}
    GROUP BY 1, 2, 3`, a);
  const byItem = new Map<string, { id: string; name: string; cat: string; dest: 'cuisine' | 'bar'; qty: number; amount: number }>();
  for (const l of lines.rows) {
    const it = itemById.get(l.id);
    const dest = l.dest === 'bar' ? 'bar' : 'cuisine';
    const cat = l.id === 'fee' ? 'livraison' : it && catById.has(String(it.cat)) ? String(it.cat) : 'autres-' + dest;
    const key = it ? 'i:' + l.id : 'n:' + l.name + ':' + dest;
    const row = byItem.get(key) || { id: l.id, name: it?.name || l.name, cat, dest, qty: 0, amount: 0 };
    row.qty += Number(l.qty); row.amount += Number(l.amount);
    byItem.set(key, row);
  }
  const itemRows = [...byItem.values()].sort((x, y) => y.amount - x.amount || x.name.localeCompare(y.name));
  const byCat = new Map<string, { id: string; name: string; dest: 'cuisine' | 'bar'; qty: number; amount: number }>();
  for (const it of itemRows) {
    const c = catById.get(it.cat);
    const name = c ? c.name : it.cat === 'livraison' ? 'Frais de livraison' : it.dest === 'bar' ? 'Autres (bar)' : 'Autres (cuisine)';
    const row = byCat.get(it.cat) || { id: it.cat, name, dest: c ? (c.dest === 'bar' ? 'bar' : 'cuisine') : it.dest, qty: 0, amount: 0 };
    row.qty += it.qty; row.amount += it.amount;
    byCat.set(it.cat, row);
  }

  const cancelled = (await pool.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(total), 0)::bigint AS amount FROM payments WHERE status = 'cancelled' AND paid_at >= ${START} AND paid_at < ${END}`, a)).rows[0];

  // cost of what left the stock: sales by station (fiches techniques), losses, and count or transfer gaps
  const st = await pool.query(`
    SELECT type, loc, COALESCE(SUM(-qty * cost), 0)::float AS value FROM stock_moves
    WHERE at >= ${START} AND at < ${END} AND type IN ('vente', 'casse', 'perime', 'repas', 'offert', 'inventaire', 'ecart')
    GROUP BY type, loc`, a);
  let cogsBar = 0, cogsCui = 0, losses = 0, gaps = 0;
  for (const m of st.rows) {
    const v = Number(m.value);
    if (m.type === 'vente') { if (m.loc === 'bar') cogsBar += v; else cogsCui += v; }
    else if (m.type === 'inventaire' || m.type === 'ecart') gaps += v;
    else losses += v;
  }

  const dayRows = [...days.values()];
  const sum = (k: keyof DayRow) => dayRows.reduce((s, d) => s + (d[k] as number), 0);
  const cui = sum('cui'), bar = sum('bar'), disc = sum('disc'), net = sum('net');
  const vat = Math.round(net * 18 / 118), ht = net - vat;
  const R = Math.round;
  const stock = { cogsBar: R(cogsBar), cogsCui: R(cogsCui), losses: R(losses), gaps: R(gaps) };
  const gross = ht - stock.cogsBar - stock.cogsCui - stock.losses - stock.gaps;
  // expenses by category, as entered on the Dépenses page (by the day they were paid)
  const expenses = await expenseTotals(range);

  return {
    from: range.from, to: range.to, dayStart: DAY_START,
    totals: { cui, bar, disc, net, vat, ht, tickets: sum('tickets'), covers: sum('covers'), cancelled: { n: cancelled.n, amount: Number(cancelled.amount) } },
    stock, gross, expenses,
    days: dayRows,
    cats: [...byCat.values()].sort((x, y) => y.amount - x.amount),
    items: itemRows,
    methods,
  };
}

/** every ticket of the range, for the Excel export */
export async function ticketList(range: Range) {
  const r = await pool.query(`
    SELECT ${dayOf('paid_at')} AS day, (extract(epoch from paid_at) * 1000)::bigint AS at, ticket_no, total, status, record
    FROM payments WHERE paid_at >= ${START} AND paid_at < ${END} ORDER BY paid_at, ticket_no LIMIT 50000`, args(range));
  return r.rows.map(t => {
    const rec = t.record || {}, sub = (rec.lines || []).reduce((s: number, l: any) => s + (Number(l.qty) || 0) * (Number(l.unit) || 0), 0);
    return {
      day: t.day, at: Number(t.at), ticket: t.ticket_no, src: String(rec.src || ''), w: rec.w ?? null, g: Number(rec.g) || 0,
      cashier: String(rec.cashier || ''), method: String(rec.method || 'cash'), doc: rec.doc === 'invoice' ? 'invoice' : 'ticket',
      sub, disc: Math.max(0, sub - Number(t.total)), total: Number(t.total), status: t.status as string,
      cancelReason: String(rec.cancelReason || ''),
    };
  });
}

export function reportRoutes(app: FastifyInstance): void {
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (!canSeeReports(req.user!)) reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
  };
  app.get('/api/reports', { preHandler: guard }, async (req, reply) => {
    const range = await parseRange(req.query as Record<string, unknown>);
    if (typeof range === 'string') return reply.code(400).send({ error: range });
    return salesReport(range);
  });
  app.get('/api/reports/tickets', { preHandler: guard }, async (req, reply) => {
    const range = await parseRange(req.query as Record<string, unknown>);
    if (typeof range === 'string') return reply.code(400).send({ error: range });
    return { from: range.from, to: range.to, tickets: await ticketList(range) };
  });
  app.get('/api/reports/today', { preHandler: guard }, async () => ({ today: await businessToday(), dayStart: DAY_START }));
}
