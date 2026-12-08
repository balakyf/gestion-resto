// Late sales: tickets the manager types in afterwards, when the till could not record them (no internet).
// The server (server/src/lateSales.ts) prices them from the menu, numbers them, takes the stock out, and counts them
// on the day they really happened. Recorded with an id chosen here, so a retry never records one twice.
import { api } from './api';
import type { Dest, Paid } from './types';

/** how far back a sale may be typed in (the server has the same limit) */
export const LATE_MAX_DAYS = 31;

/** one line of the ticket being typed in: the menu item, the options ticked, the price the menu gives */
export interface LateLine { key: string; id: string; name: string; sel: Record<number, number[]>; detail: string; unit: number; dest: Dest; qty: number }
export type LateSale = Paid & { late: { by: string; at: number; note?: string } };

export const newLateId = (): string => 'late-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

/** the same item with the same options goes on one line, one more each time */
export function addLine(lines: LateLine[], l: Omit<LateLine, 'key' | 'qty'>): LateLine[] {
  const key = l.id + '|' + JSON.stringify(Object.keys(l.sel).sort().map(k => [k, [...l.sel[Number(k)]].sort((a, b) => a - b)]));
  return lines.some(x => x.key === key) ? lines.map(x => (x.key === key ? { ...x, qty: x.qty + 1 } : x)) : lines.concat({ ...l, key, qty: 1 });
}
/** a quantity brought to 0 removes the line */
export const setQty = (lines: LateLine[], key: string, qty: number): LateLine[] =>
  qty > 0 ? lines.map(x => (x.key === key ? { ...x, qty } : x)) : lines.filter(x => x.key !== key);
export const linesTotal = (lines: LateLine[]): number => lines.reduce((a, l) => a + l.qty * l.unit, 0);

/** the time of the sale, from the date and hour fields (the restaurant's clock: the browser's) */
export function lateAt(day: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return NaN;
  return new Date(day + 'T' + time + ':00').getTime();
}

/** what stops the ticket from being saved, in words; '' when it can go */
export function lateProblem(at: number, lines: LateLine[], now: number): string {
  if (!Number.isFinite(at)) return 'Indiquez la date et l’heure de la vente.';
  if (at > now + 60000) return 'La vente est dans le futur.';
  if (at < now - LATE_MAX_DAYS * 86400000) return 'Une vente de plus de ' + LATE_MAX_DAYS + ' jours ne peut plus être ajoutée.';
  if (!lines.length) return 'Ajoutez au moins un article.';
  return '';
}

const fail = (r: { status: number; data: any }, what: string) => new Error(r.data?.error || (r.status ? what + ' (' + r.status + ')' : 'Connexion au serveur impossible : réessayez.'));

export async function fetchLateSales(): Promise<LateSale[]> {
  const r = await api('GET', '/api/late-sales');
  if (r.status !== 200) throw fail(r, 'Ventes indisponibles');
  return r.data.sales;
}
export async function saveLateSale(b: { id: string; at: number; lines: LateLine[]; w: string | null; g: number; note: string }): Promise<LateSale> {
  const r = await api('POST', '/api/late-sales', { ...b, lines: b.lines.map(l => ({ id: l.id, qty: l.qty, sel: l.sel })) });
  if (r.status !== 200) throw fail(r, 'Vente non enregistrée');
  return r.data.sale;
}
export async function cancelLateSale(id: string, reason: string): Promise<LateSale> {
  const r = await api('POST', '/api/late-sales/' + encodeURIComponent(id) + '/cancel', { reason });
  if (r.status !== 200) throw fail(r, 'Annulation impossible');
  return r.data.sale;
}
