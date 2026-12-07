// Online delivery orders: the customer page on the main address. No account. The customer sends a basket with a
// name, a phone and an address; the order waits at the till as an alert of kind 'web' until the cashier has called
// the customer and accepted it. Ordering is open inside the opening hours (back-office) and when the till has not
// paused it.
import { pool } from './db.js';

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

async function read(k: string): Promise<any> {
  return (await pool.query('SELECT value FROM entities WHERE key = $1', [k])).rows[0]?.value;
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
