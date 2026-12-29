// Service times: keeps the timers of the kitchen and bar screens (sent, accepted, ready, served) for every line,
// and builds the figures of the back-office page « Temps de service ». One station at a time: a grilled fish and a
// beer have nothing in common, so their times are never averaged together.
import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import { requireUser } from './auth.js';
import { onApplied, type Applied } from './applied.js';
import { DAY_START, REPORT_TZ, canSeeReports, parseRange, type Range } from './reports.js';

export type Station = 'cuisine' | 'bar';
/** minutes after which a dish is late, when its category says nothing (same values in client/src/lib/times.ts) */
export const DEFAULT_LATE: Record<Station, number> = { cuisine: 20, bar: 8 };
/** « très en retard » from this many times the limit */
export const VERY_LATE = 1.5;
/** a dish ready for longer than this before it is served stayed too long on the counter */
export const COUNTER_MIN = 6;
/** ticked later than this: the screen was forgotten, it says nothing about the kitchen */
export const FORGOTTEN_MIN = 180;
const WORST = 15;

// ---------- keeping the times ----------

type Rec = {
  uid: string; w: string | null; item: string; name: string; dest: Station; tid: string; kind: string; round: string;
  sent: number | null; accepted: number | null; ready: number | null; served: boolean; cancelled: boolean; cancelled_at: number | null; unavail: boolean;
};

/** a time written by a screen: nothing before 2020, and never later than the server's own clock */
const stamp = (t: unknown, now: number): number | null => (typeof t === 'number' && Number.isFinite(t) && t > 1.577e12 ? Math.min(t, now) : null);

const recOf = (l: any, o: any, tid: string, now: number): Rec => ({
  uid: l.uid, w: o.w ? String(o.w) : null, item: String(l.id || ''), name: String(l.name || ''), dest: l.dest === 'bar' ? 'bar' : 'cuisine',
  tid, kind: o.kind === 'take' || o.kind === 'deliv' ? o.kind : l.qr ? 'qr' : 'table', round: String(l.round || ''),
  sent: stamp(l.sentAt, now), accepted: stamp(l.acceptedAt, now), ready: stamp(l.readyAt, now),
  served: l.status === 'served', cancelled: l.status === 'cancelled', cancelled_at: l.status === 'cancelled' ? stamp(l.cancelledAt, now) ?? now : null, unavail: !!l.unavail,
});

/** the lines whose status changed in this save, with everything their timers know */
export function changedLines(a: Applied, now = Date.now()): Rec[] {
  const out = new Map<string, Rec>();
  // « Annuler toute la commande »: the order is gone, a 'void' record says it was cancelled and not paid
  for (const [k, v] of Object.entries(a.set)) {
    const x = v?.value as any;
    if (!k.startsWith('alert:') || x?.kind !== 'void' || a.prev?.[k]) continue;
    const tid = String(x.table || ''), o = a.del.includes('order:' + tid) ? a.prev?.['order:' + tid] as any : null;
    if (!o || !Array.isArray(o.lines) || /-R\d+$/.test(tid)) continue;
    for (const l of o.lines) if (l && typeof l.uid === 'string' && l.status && l.status !== 'draft' && l.status !== 'cancelled') out.set(l.uid, { ...recOf(l, o, tid, now), cancelled: true, cancelled_at: now });
  }
  for (const [k, v] of Object.entries(a.set)) {
    if (!k.startsWith('order:')) continue;
    const o = v?.value as any, tid = k.slice('order:'.length);
    if (!o || !Array.isArray(o.lines)) continue;
    const before = new Map<string, unknown>(((a.prev?.[k] as any)?.lines || []).map((l: any) => [l?.uid, l?.status]));
    // a cancelled ticket put back to pay: its dishes were cooked and served long before
    if (/-R\d+$/.test(tid)) continue;
    for (const l of o.lines) {
      if (!l || typeof l.uid !== 'string' || !l.status || l.status === 'draft' || before.get(l.uid) === l.status) continue;
      out.set(l.uid, recOf(l, o, tid, now));
    }
  }
  // always in the same order, so two saves at the same moment never wait for each other
  return [...out.values()].sort((x, y) => (x.uid < y.uid ? -1 : 1));
}

onApplied(a => {
  const recs = changedLines(a);
  if (!recs.length) return;
  pool.query(`INSERT INTO line_stats AS s (uid, w, item, name, dest, tid, kind, round, sent_at, accepted_at, ready_at, served_at, cancelled, cancelled_at, unavail)
      SELECT uid, w, item, name, dest, tid, kind, round, to_timestamp(sent / 1000), to_timestamp(accepted / 1000), to_timestamp(ready / 1000),
        CASE WHEN served THEN now() END, cancelled, to_timestamp(cancelled_at / 1000), unavail
      FROM jsonb_to_recordset($1::jsonb) AS t(uid text, w text, item text, name text, dest text, tid text, kind text, round text,
        sent float8, accepted float8, ready float8, served bool, cancelled bool, cancelled_at float8, unavail bool)
    ON CONFLICT (uid) DO UPDATE SET w = COALESCE(EXCLUDED.w, s.w), cancelled = s.cancelled OR EXCLUDED.cancelled, unavail = s.unavail OR EXCLUDED.unavail,
      item = COALESCE(s.item, EXCLUDED.item), name = COALESCE(s.name, EXCLUDED.name), dest = COALESCE(s.dest, EXCLUDED.dest),
      tid = COALESCE(s.tid, EXCLUDED.tid), kind = COALESCE(s.kind, EXCLUDED.kind), round = COALESCE(s.round, EXCLUDED.round),
      sent_at = COALESCE(s.sent_at, EXCLUDED.sent_at), accepted_at = COALESCE(s.accepted_at, EXCLUDED.accepted_at), ready_at = COALESCE(s.ready_at, EXCLUDED.ready_at),
      served_at = COALESCE(s.served_at, EXCLUDED.served_at), cancelled_at = COALESCE(s.cancelled_at, EXCLUDED.cancelled_at)`, [JSON.stringify(recs)])
    .catch(e => console.error('line times:', e.message));
});

// ---------- the figures ----------

/** a line sent during the range; times in milliseconds, `day` and `hour` in the restaurant's time zone */
export type TimeRow = {
  w: string | null; item: string; name: string; tid: string; kind: string; round: string; day: string; hour: number;
  sent: number; accepted: number | null; ready: number | null; served: number | null; cancelled: boolean; cancelledAt: number | null; unavail: boolean;
};
type Carte = { cats?: { id: string; name: string; dest?: string; late?: number }[]; items?: { id: string; name: string; cat: string }[] };

/** minutes between two moments; null when one is missing, when the screens' clocks disagree, or when the tick was forgotten */
export function gap(from: number | null, to: number | null): number | null {
  if (from == null || to == null) return null;
  const m = (to - from) / 60000;
  return m < -2 || m > FORGOTTEN_MIN ? null : Math.max(0, m);
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const nums = (xs: (number | null)[]) => xs.filter((x): x is number => x != null);
const avg = (xs: (number | null)[]): number | null => { const v = nums(xs); return v.length ? round1(v.reduce((a, b) => a + b, 0) / v.length) : null; };
/** the value below which a share of the times fall */
function quantile(xs: number[], q: number): number {
  const v = xs.slice().sort((a, b) => a - b), i = (v.length - 1) * q, lo = Math.floor(i);
  return round1(v[lo] + ((v[lo + 1] ?? v[lo]) - v[lo]) * (i - lo));
}
function groupBy<T, K>(xs: T[], key: (x: T) => K): Map<K, T[]> {
  const m = new Map<K, T[]>();
  for (const x of xs) { const k = key(x), g = m.get(k); if (g) g.push(x); else m.set(k, [x]); }
  return m;
}

export function summarize(rows: TimeRow[], carte: Carte, station: Station, now = Date.now()) {
  const items = new Map((carte.items || []).map(i => [String(i.id), i]));
  const cats = new Map((carte.cats || []).map(c => [String(c.id), c]));
  const kept = rows.filter(r => !r.cancelled);
  const timed = kept.flatMap(r => {
    const mins = gap(r.sent, r.ready);
    if (mins == null) return [];
    const it = items.get(r.item), cat = it && cats.get(String(it.cat));
    const limit = cat?.late && cat.late > 0 ? cat.late : DEFAULT_LATE[station];
    return [{ ...r, mins, limit, late: mins >= limit, it, cat, serve: gap(r.ready, r.served), wait: gap(r.sent, r.served) }];
  });
  type T = (typeof timed)[number];
  const stat = (g: T[]) => ({ n: g.length, avg: avg(g.map(r => r.mins)) ?? 0, late: g.filter(r => r.late).length });
  const isForgotten = (r: TimeRow) => (r.ready == null ? now - r.sent : r.ready - r.sent) > FORGOTTEN_MIN * 60000;
  const veryLate = timed.filter(r => r.mins >= r.limit * VERY_LATE).length, late = timed.filter(r => r.late).length;

  const gaps = [...groupBy(timed, r => r.tid + '|' + r.round).values()].filter(g => g.length > 1)
    .map(g => gap(Math.min(...g.map(r => r.ready!)), Math.max(...g.map(r => r.ready!))));
  const cancelled = rows.filter(r => r.cancelled && !r.unavail), before = cancelled.filter(r => r.ready == null);
  // Monday = 1 … Sunday = 7
  const weekday = (day: string) => new Date(day + 'T00:00:00Z').getUTCDay() || 7;

  return {
    station,
    total: {
      ...stat(timed), onTime: timed.length - late, bitLate: late - veryLate, veryLate,
      accept: avg(timed.map(r => gap(r.sent, r.accepted))), prep: avg(timed.map(r => gap(r.accepted, r.ready))),
      serve: avg(timed.map(r => r.serve)), wait: avg(timed.map(r => r.wait)), forgotten: kept.filter(isForgotten).length,
    },
    hours: [...groupBy(timed, r => r.hour)].map(([h, g]) => ({ h, ...stat(g) })).sort((a, b) => (a.h + 24 - DAY_START) % 24 - (b.h + 24 - DAY_START) % 24),
    weekdays: [...groupBy(timed, r => weekday(r.day))].map(([d, g]) => ({ d, ...stat(g) })).sort((a, b) => a.d - b.d),
    days: [...groupBy(timed, r => r.day)].map(([day, g]) => ({ day, ...stat(g) })).sort((a, b) => (a.day < b.day ? -1 : 1)),
    items: [...groupBy(timed, r => (r.it ? 'i:' + r.item : 'n:' + r.name)).values()].map(g => ({
      id: g[0].item, name: g[0].it?.name || g[0].name, cat: g[0].cat?.name || '', limit: g[0].limit, ...stat(g),
      // most of the time between these two: a single odd evening does not count
      lo: quantile(g.map(r => r.mins), 0.1), hi: quantile(g.map(r => r.mins), 0.9),
    })).sort((a, b) => b.avg - a.avg || a.name.localeCompare(b.name)),
    cats: [...groupBy(timed.filter(r => r.cat), r => r.cat!.id)].map(([id, g]) => ({ id, name: g[0].cat!.name, limit: g[0].limit, ...stat(g) })).sort((a, b) => b.avg - a.avg),
    waiters: [...groupBy(timed.filter(r => r.w && r.serve != null), r => r.w!)].map(([w, g]) => ({
      w, n: g.length, serve: avg(g.map(r => r.serve)) ?? 0, long: g.filter(r => r.serve! > COUNTER_MIN).length,
    })).sort((a, b) => b.serve - a.serve),
    kinds: ['table', 'qr', 'take', 'deliv'].flatMap(kind => { const g = timed.filter(r => r.kind === kind); return g.length ? [{ kind, ...stat(g), wait: avg(g.map(r => r.wait)) }] : []; }),
    firstLast: { n: gaps.length, avg: avg(gaps) },
    counter: timed.filter(r => r.serve != null && r.serve > COUNTER_MIN).length,
    cancels: { before: before.length, waited: avg(before.map(r => gap(r.sent, r.cancelledAt))), after: cancelled.length - before.length, unavail: rows.filter(r => r.unavail).length },
    worst: timed.filter(r => r.late).sort((a, b) => (b.mins - b.limit) - (a.mins - a.limit)).slice(0, WORST)
      .map(r => ({ name: r.name, tid: r.tid, kind: r.kind, at: r.sent, w: r.w, mins: round1(r.mins), limit: r.limit })),
  };
}

export async function timesReport(range: Range, station: Station) {
  const ms = (col: string) => `(extract(epoch from ${col}) * 1000)::float8`;
  const local = (col: string) => `(${col} AT TIME ZONE $4)`;
  const r = await pool.query(`
    SELECT w, COALESCE(item, '') AS item, COALESCE(name, '') AS name, COALESCE(tid, '') AS tid, COALESCE(kind, 'table') AS kind, COALESCE(round, '') AS round,
      to_char(${local('sent_at')} - make_interval(hours => $3), 'YYYY-MM-DD') AS day, extract(hour from ${local('sent_at')})::int AS hour,
      ${ms('sent_at')} AS sent, ${ms('accepted_at')} AS accepted, ${ms('ready_at')} AS ready, ${ms('served_at')} AS served, ${ms('cancelled_at')} AS "cancelledAt", cancelled, unavail
    FROM line_stats
    WHERE dest = $5 AND strpos(uid, '~') = 0 -- a line split between two bills was cooked once
      AND sent_at >= (($1::date + make_interval(hours => $3)) AT TIME ZONE $4) AND sent_at < ((($2::date + 1) + make_interval(hours => $3)) AT TIME ZONE $4)`,
  [range.from, range.to, DAY_START, REPORT_TZ, station]);
  const carte = (await pool.query(`SELECT value FROM entities WHERE key = 'carte'`)).rows[0]?.value || {};
  const since = (await pool.query(`SELECT ${ms('min(sent_at)')} AS at FROM line_stats`)).rows[0].at as number | null;
  return { from: range.from, to: range.to, since, ...summarize(r.rows, carte, station) };
}

export function timesRoutes(app: FastifyInstance): void {
  app.get('/api/times', { preHandler: requireUser }, async (req, reply) => {
    if (!canSeeReports(req.user!)) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    const q = req.query as Record<string, unknown>, range = await parseRange(q);
    if (typeof range === 'string') return reply.code(400).send({ error: range });
    return timesReport(range, q.station === 'bar' ? 'bar' : 'cuisine');
  });
}
