// Table bookings and private event requests sent from the website, as the till handles them: the list of requests
// waiting for a call, confirm (a booking gets a table) or refuse, today's bookings, and the tables already taken
// near a time. Pure actions for getStore().update; the server stamps who did it and when.
import type { EventInput } from '../../lib/store';
import type { EventReq, Resa, State } from '../../lib/types';

export type Req = { kind: 'resa'; r: Resa } | { kind: 'event'; e: EventReq };

/** a request still waiting rings again this often */
export const REQ_REPEAT = 10 * 60000;
/** a booking on the same table this close in time (minutes) makes the table taken */
const CLASH_MIN = 120;

export const reqId = (x: Req): string => (x.kind === 'resa' ? x.r.id : x.e.id);
const reqAt = (x: Req): number => (x.kind === 'resa' ? x.r.createdAt : x.e.createdAt) || 0;

/** bookings and events waiting for the till's call, oldest first */
export function waitingRequests(st: State): Req[] {
  const list: Req[] = [
    ...Object.values(st.resa || {}).filter(r => r.status === 'request').map(r => ({ kind: 'resa' as const, r })),
    ...Object.values(st.events || {}).filter(e => e.status === 'request').map(e => ({ kind: 'event' as const, e })),
  ];
  return list.sort((a, b) => reqAt(a) - reqAt(b));
}

/** the requests not seen before; none on the first look (`seen` null), so opening the screen does not ring */
export const freshIds = (seen: Set<string> | null, list: Req[]): Req[] => (seen ? list.filter(x => !seen.has(reqId(x))) : []);

export const confirmResa = (id: string, table: string) => (d: State): EventInput | void => {
  const r = d.resa?.[id];
  if (!r || r.status !== 'request' || !table) return;
  r.status = 'upcoming'; r.table = table;
  return { kind: 'resa', tid: table, text: 'Réservation confirmée · ' + r.name + ' · ' + r.n + ' pers. · Table ' + table + ' · ' + r.day + ' ' + r.at };
};

export const refuseResa = (id: string) => (d: State): EventInput | void => {
  const r = d.resa?.[id];
  if (!r || r.status !== 'request') return;
  r.status = 'refused'; r.table = '';
  return { kind: 'resa', text: 'Réservation refusée · ' + r.name };
};

const closeEvent = (status: 'confirmed' | 'refused', word: string) => (id: string, staffNote: string) => (d: State): EventInput | void => {
  const e = d.events?.[id];
  if (!e || e.status !== 'request') return;
  e.status = status; e.staffNote = staffNote.trim();
  return { kind: 'event', text: 'Événement ' + word + ' · ' + e.type + ' · ' + e.name };
};
export const confirmEvent = closeEvent('confirmed', 'confirmé');
export const refuseEvent = closeEvent('refused', 'refusé');

/** the day's bookings that are on (to come or already seated), by time */
export const todayResas = (st: State, today: string): Resa[] =>
  Object.values(st.resa || {}).filter(r => r.day === today && (r.status === 'upcoming' || r.status === 'seated')).sort((a, b) => a.at.localeCompare(b.at));

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** table id → the other booking that holds it on that day within two hours of `at` */
export function tableClashes(st: State, day: string, at: string, exceptId: string): Record<string, Resa> {
  const out: Record<string, Resa> = {}, t = minutes(at);
  for (const r of Object.values(st.resa || {})) {
    if (r.id === exceptId || r.day !== day || !r.table || (r.status !== 'upcoming' && r.status !== 'seated')) continue;
    if (Math.abs(minutes(r.at) - t) <= CLASH_MIN && !out[r.table]) out[r.table] = r;
  }
  return out;
}
