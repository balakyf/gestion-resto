// Online ordering hours, checked in Lomé time. The server decides (server/src/online.ts, same rule); the till
// uses this copy to show « fermées (horaires) » next to its pause switch.
import type { Hours } from './types';

export const DEFAULT_HOURS: Hours = { from: '11:00', to: '22:30', days: [0, 1, 2, 3, 4, 5, 6] };

const minutes = (hhmm: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return h < 24 && mi < 60 ? h * 60 + mi : null;
};

const DAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
let lome: Intl.DateTimeFormat | null = null;

/** the weekday (0 = Sunday) and the minute of the day in Lomé */
function clock(now: Date): { day: number; min: number } {
  try {
    lome ||= new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lome', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(lome.formatToParts(now).map(x => [x.type, x.value]));
    return { day: DAYS[p.weekday] ?? 0, min: Number(p.hour) * 60 + Number(p.minute) };
  } catch {
    // an old browser without time zones: Lomé is UTC all year
    return { day: now.getUTCDay(), min: now.getUTCHours() * 60 + now.getUTCMinutes() };
  }
}

/** inside the hours? A closing time before the opening time closes after midnight: those hours belong to the
 *  day the evening started on. */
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
