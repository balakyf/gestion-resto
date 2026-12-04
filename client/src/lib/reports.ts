// Sales reports: periods, the server's figures (/api/reports) and the profit and loss statement built from them.
import { api } from './api';

export interface DayRow { day: string; cui: number; bar: number; disc: number; net: number; tickets: number; covers: number }
export interface CatRow { id: string; name: string; dest: 'cuisine' | 'bar'; qty: number; amount: number }
export interface ItemRow extends CatRow { cat: string }
export interface Report {
  from: string; to: string; dayStart: number;
  totals: { cui: number; bar: number; disc: number; net: number; vat: number; ht: number; tickets: number; covers: number; cancelled: { n: number; amount: number } };
  /** cost of what left the stock: sales by station (fiches techniques), losses, count and transfer gaps (negative = found more) */
  stock: { cogsBar: number; cogsCui: number; losses: number; gaps: number };
  /** margin before the kitchen's purchases (expenses « Achats cuisine »), which the statement takes off */
  gross: number;
  /** expenses of the range by category */
  expenses: Record<string, number>;
  days: DayRow[];
  cats: CatRow[];
  items: ItemRow[];
  methods: Record<string, number>;
}
export interface TicketRow {
  day: string; at: number; ticket: number; src: string; w: string | null; g: number; cashier: string; method: string; doc: 'ticket' | 'invoice';
  sub: number; disc: number; total: number; status: 'paid' | 'cancelled'; cancelReason: string;
}

export type Period = 'today' | 'yesterday' | '7' | '30' | '90' | 'month' | 'custom';
export const PERIODS: [Period, string][] = [['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['7', '7 jours'], ['30', '30 jours'], ['90', '90 jours'], ['month', 'Ce mois'], ['custom', 'Dates']];
/** a business day starts at 05:00: a night service that ends after midnight belongs to the day it started */
export const DAY_START = 5;

const iso = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
export const addDays = (day: string, n: number): string => { const [y, m, d] = day.split('-').map(Number); return iso(new Date(y, m - 1, d + n)); };
export const businessDay = (now = Date.now()): string => iso(new Date(now - DAY_START * 3600000));
export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000) + 1;

export function rangeOf(p: Period, now = Date.now(), custom?: { from: string; to: string }): { from: string; to: string } {
  const today = businessDay(now);
  switch (p) {
    case 'today': return { from: today, to: today };
    case 'yesterday': { const y = addDays(today, -1); return { from: y, to: y }; }
    case 'month': return { from: today.slice(0, 8) + '01', to: today };
    case 'custom': return custom && custom.from && custom.to ? (custom.from <= custom.to ? custom : { from: custom.to, to: custom.from }) : { from: today, to: today };
    default: return { from: addDays(today, 1 - Number(p)), to: today };
  }
}

/** "6 déc. 2026", "6 – 12 déc. 2026", "28 nov. – 4 déc. 2026" */
export function rangeLabel(from: string, to: string): string {
  const d = (s: string) => { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd); };
  const f = d(from), t = d(to);
  const full = (x: Date) => x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
  if (from === to) return full(t);
  if (f.getFullYear() !== t.getFullYear()) return full(f) + ' – ' + full(t);
  if (f.getMonth() !== t.getMonth()) return f.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' – ' + full(t);
  return f.getDate() + ' – ' + full(t);
}
export const dayLabel = (day: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('fr-FR', o);
};
export const dayDate = (day: string): Date => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };

export async function fetchReport(from: string, to: string): Promise<Report> {
  const r = await api('GET', '/api/reports?from=' + from + '&to=' + to);
  if (r.status !== 200) throw new Error(r.data?.error || (r.status ? 'Rapport indisponible (' + r.status + ')' : 'Connexion au serveur impossible'));
  return r.data as Report;
}
export async function fetchTickets(from: string, to: string): Promise<TicketRow[]> {
  const r = await api('GET', '/api/reports/tickets?from=' + from + '&to=' + to);
  if (r.status !== 200) throw new Error(r.data?.error || 'Liste des tickets indisponible');
  return r.data.tickets as TicketRow[];
}

export const METHOD_LABEL: Record<string, string> = { cash: 'Espèces', momo: 'Mobile money', card: 'Carte bancaire', tab: 'Ardoise' };

/** one line of the profit and loss statement; `sign` -1 is taken away, `total` is a subtotal */
export interface PnlLine { label: string; amount: number; sign?: 1 | -1; total?: boolean; note?: string }

export const EXP_CATS: [string, string][] = [
  ['achats', 'Achats cuisine'], ['fournisseurs', 'Fournisseurs boissons'], ['factures', 'Électricité & eau'], ['energie', 'Gaz & charbon'],
  ['transport', 'Transport'], ['entretien', 'Entretien'], ['salaires', 'Salaires & avances'], ['divers', 'Divers'],
];
export const expCatName = (id: string): string => EXP_CATS.find(c => c[0] === id)?.[1] || id;
/** expense categories counted as charges; « Fournisseurs boissons » is not: drinks cost what left the bar's stock */
const CHARGES = ['factures', 'energie', 'transport', 'entretien', 'divers', 'salaires'];

/** the statement's key figures: gross margin after the kitchen's purchases, charges, result */
export function pnlTotals(r: Report): { gross: number; charges: number; payroll: number; result: number; achats: number; suppliers: number } {
  const e = r.expenses || {}, achats = e.achats || 0;
  const gross = r.gross - achats;
  const charges = Object.entries(e).filter(([k]) => CHARGES.includes(k) || !EXP_CATS.some(c => c[0] === k)).reduce((s, [, v]) => s + v, 0);
  return { gross, charges, payroll: e.salaires || 0, result: gross - charges, achats, suppliers: e.fournisseurs || 0 };
}

export function pnl(r: Report): PnlLine[] {
  const t = r.totals, s = r.stock, e = r.expenses || {}, k = pnlTotals(r);
  const out: PnlLine[] = [
    { label: 'Ventes cuisine', amount: t.cui },
    { label: 'Ventes bar', amount: t.bar },
    { label: 'Remises et offerts', amount: t.disc, sign: -1 },
    { label: 'Chiffre d’affaires TTC', amount: t.net, total: true },
    { label: 'TVA collectée (18 %)', amount: t.vat, sign: -1 },
    { label: 'Chiffre d’affaires HT', amount: t.ht, total: true },
    { label: 'Coût des boissons (sorties de stock bar)', amount: s.cogsBar, sign: -1 },
    { label: 'Coût cuisine (sorties de stock cuisine)', amount: s.cogsCui, sign: -1 },
    { label: 'Achats cuisine (dépenses)', amount: k.achats, sign: -1 },
    { label: 'Pertes de stock (casse, périmés, repas, offerts)', amount: s.losses, sign: -1 },
  ];
  if (s.gaps) out.push({ label: 'Écarts d’inventaire et de transfert', amount: Math.abs(s.gaps), sign: s.gaps > 0 ? -1 : 1 });
  out.push({ label: 'Marge brute', amount: k.gross, total: true });
  for (const c of [...CHARGES.filter(c => c !== 'salaires'), ...Object.keys(e).filter(x => !EXP_CATS.some(c => c[0] === x)), 'salaires']) {
    if (c === 'salaires' || e[c]) out.push({ label: c === 'salaires' ? 'Salaires & avances' : expCatName(c), amount: e[c] || 0, sign: -1 });
  }
  out.push({ label: 'Résultat', amount: k.result, total: true });
  return out;
}

/** "−12 500 F", "12 500 F" as on the statement */
export const signed = (l: PnlLine, f: (n: number) => string): string => (l.sign === -1 && l.amount ? '−' : '') + (l.amount < 0 && l.total ? '−' : '') + f(Math.abs(l.amount));
export const pct = (part: number, whole: number): string => (whole ? Math.round((part / whole) * 100) : 0) + ' %';
