// Service times: the limits behind the timers' colours, and the figures of the page « Temps de service »
// (/api/times, built by server/src/times.ts).
import { api } from './api';
import { addDays, daysBetween } from './reports';
import type { Dest } from './types';

/** minutes after which a dish is late when its category says nothing (same values in server/src/times.ts) */
export const DEFAULT_LATE: Record<Dest, number> = { cuisine: 20, bar: 8 };
/** the timer turns orange at this share of the limit: 12 of 20 minutes in the kitchen, 4 of 8 at the bar */
const WARN: Record<Dest, number> = { cuisine: 0.6, bar: 0.5 };

export type Level = 'ok' | 'warn' | 'bad';
export function levelOf(mins: number, late: number | undefined, dest: Dest): Level {
  const limit = late && late > 0 ? late : DEFAULT_LATE[dest];
  return mins >= limit ? 'bad' : mins >= limit * WARN[dest] ? 'warn' : 'ok';
}
export const worstOf = (ls: Level[]): Level => (ls.includes('bad') ? 'bad' : ls.includes('warn') ? 'warn' : 'ok');

export interface Stat { n: number; avg: number; late: number }
export interface ItemTime extends Stat { id: string; name: string; cat: string; limit: number; lo: number; hi: number }
export type OrderKind = 'table' | 'qr' | 'take' | 'deliv';
export interface Times {
  from: string; to: string; station: Dest;
  /** when the first time was kept: nothing exists before */
  since: number | null;
  total: Stat & { onTime: number; bitLate: number; veryLate: number; accept: number | null; prep: number | null; serve: number | null; wait: number | null; forgotten: number };
  hours: (Stat & { h: number })[];
  /** 1 = Monday … 7 = Sunday */
  weekdays: (Stat & { d: number })[];
  days: (Stat & { day: string })[];
  items: ItemTime[];
  cats: (Stat & { id: string; name: string; limit: number })[];
  waiters: { w: string; n: number; serve: number; long: number }[];
  kinds: (Stat & { kind: OrderKind; wait: number | null })[];
  /** between the first and the last dish of one round */
  firstLast: { n: number; avg: number | null };
  counter: number;
  cancels: { before: number; waited: number | null; after: number; unavail: number };
  worst: { name: string; tid: string; kind: OrderKind; at: number; w: string | null; mins: number; limit: number }[];
}

export async function fetchTimes(from: string, to: string, station: Dest): Promise<Times> {
  const r = await api('GET', '/api/times?from=' + from + '&to=' + to + '&station=' + station);
  if (r.status !== 200) throw new Error(r.data?.error || (r.status ? 'Temps indisponibles (' + r.status + ')' : 'Connexion au serveur impossible'));
  return r.data as Times;
}

/** "45 s", "2,5 min", "18 min", "1 h 05" */
export function fmtMin(m: number | null | undefined): string {
  if (m == null) return '—';
  if (m < 1) return Math.round(m * 60) + ' s';
  if (m < 9.95) return String(Math.round(m * 10) / 10).replace('.', ',') + ' min';
  const r = Math.round(m);
  return r < 60 ? r + ' min' : Math.floor(r / 60) + ' h ' + String(r % 60).padStart(2, '0');
}

export type Step = 'day' | 'week' | 'month';
/** a point per day up to 45 days, then per week, then per month. `key` is the first day of the point. */
export function evolution(days: Times['days'], from: string, to: string): { step: Step; points: (Stat & { key: string })[] } {
  const span = daysBetween(from, to), step: Step = span <= 45 ? 'day' : span <= 180 ? 'week' : 'month';
  const keyOf = (day: string) => step === 'day' ? day : step === 'month' ? day.slice(0, 8) + '01'
    : addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const m = new Map<string, { n: number; sum: number; late: number }>();
  for (const d of days) {
    const k = keyOf(d.day), g = m.get(k) || { n: 0, sum: 0, late: 0 };
    g.n += d.n; g.sum += d.avg * d.n; g.late += d.late;
    m.set(k, g);
  }
  return { step, points: [...m].map(([key, g]) => ({ key, n: g.n, avg: Math.round(g.sum / g.n * 10) / 10, late: g.late })).sort((a, b) => (a.key < b.key ? -1 : 1)) };
}
