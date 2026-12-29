// Bills as the cashier sees them: waiting (from an order whose bill was asked) or paid on this till.
import { money } from '../../lib/format';
import { subTotal } from '../../lib/print';
import type { CashMove, Discount, Order, PaidLine, State } from '../../lib/types';

export interface Bill {
  id: string; src: string; zone: string; w: string | null; g: number; at: number; mode: string; outdated: number;
  status: 'pending' | 'paid' | 'cancelled'; discount: Discount | null; lines: PaidLine[];
  paidAt?: number; recv?: number; change?: number; total?: number; ticket?: number; doc?: 'ticket' | 'invoice';
  invName?: string; invNif?: string; cashier?: string; cancelledBy?: string; cancelReason?: string;
}

export type CashSheet =
  | { k: 'receipt'; id: string; reprint?: boolean } | { k: 'discount' } | { k: 'cancel'; id: string }
  | { k: 'open' } | { k: 'close' } | { k: 'closed'; counted: number; exp: number; sales: SalesSplit }
  | { k: 'moves'; kind?: 'out' | 'in' } | { k: 'moveCancel'; id: string };

export const totalOf = (b: Bill): number =>
  b.status !== 'pending' && Number.isFinite(b.total) ? b.total! : Math.max(0, subTotal(b) - (b.discount ? b.discount.amount : 0));

export function billOf(tid: string, o: Order, zoneOf: (tid: string) => string): Bill {
  return {
    id: tid, src: tid, w: o.w, g: o.g, at: o.bill!.at, mode: o.bill!.mode, outdated: o.bill!.outdated || 0, status: 'pending', discount: o.discount || null,
    zone: o.kind === 'take' ? 'À emporter · ' + (o.cust ? o.cust.name : '') : o.kind === 'deliv' ? 'Livraison · ' + (o.cust ? o.cust.name : '') : zoneOf(tid),
    lines: o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled').map(l => ({ id: l.id, dest: l.dest, name: l.name, qty: l.qty, detail: l.detail || '', ...(l.variant !== undefined ? { variant: l.variant } : {}), unit: l.unit }))
      .concat(o.fee ? [{ id: 'fee', dest: 'cuisine' as const, name: 'Frais de livraison', qty: 1, detail: '', unit: o.fee }] : []),
  };
}

/** bills waiting, then the tickets of the current till (a ticket still being sent has no till yet) */
export function allBills(st: State, zoneOf: (tid: string) => string): Bill[] {
  const out: Bill[] = [];
  for (const [tid, o] of Object.entries(st.orders || {})) if (o.bill) out.push(billOf(tid, o, zoneOf));
  const shift = st.shift;
  for (const b of st.paid || []) {
    if (shift && b.shiftId != null && b.shiftId !== shift.id) continue;
    out.push({ ...b, w: b.w || null, zone: b.zone || '', g: b.g || 1, at: b.at || b.paidAt, mode: b.mode || 'print', outdated: 0, status: b.status === 'cancelled' ? 'cancelled' : 'paid' });
  }
  return out;
}

/** what the till sold, kitchen apart from bar. Delivery fees belong to neither, and a discount is taken off the whole bill,
 *  so both are kept apart: cui + bar + fee − disc = total, the cash taken in. */
export interface SalesSplit { cui: number; bar: number; fee: number; disc: number; total: number }
export function salesSplit(bills: Bill[]): SalesSplit {
  const s: SalesSplit = { cui: 0, bar: 0, fee: 0, disc: 0, total: 0 };
  for (const b of bills) {
    if (b.status !== 'paid') continue;
    for (const l of b.lines) s[l.id === 'fee' ? 'fee' : l.dest === 'bar' ? 'bar' : 'cui'] += l.qty * l.unit;
    s.total += totalOf(b);
  }
  s.disc = s.cui + s.bar + s.fee - s.total;
  return s;
}
/** the same, as the lines shown on the closing screens and printed on the report */
export const salesRows = (s: SalesSplit): [string, string][] => [
  ['Ventes cuisine', money(s.cui)], ['Ventes bar', money(s.bar)],
  ...(s.fee ? [['Frais de livraison', money(s.fee)] as [string, string]] : []),
  ...(s.disc ? [['Remises', '−' + money(s.disc)] as [string, string]] : []),
];

export const DENOMS: [number, string][] = [[10000, 'Billet'], [5000, 'Billet'], [2000, 'Billet'], [1000, 'Billet'], [500, 'Billet'], [500, 'Pièce'], [250, 'Pièce'], [200, 'Pièce'], [100, 'Pièce'], [50, 'Pièce'], [25, 'Pièce']];

// ---- cash moves: money taken out of the drawer or put in while the till is open ----

export const MOVE_REASONS: Record<'out' | 'in', [string, string][]> = {
  out: [['marche', 'Achat au marché'], ['banque', 'Dépôt à la banque'], ['depense', 'Dépense'], ['autre', 'Autre sortie']],
  in: [['monnaie', 'Appoint de monnaie'], ['retour', 'Reste du marché'], ['autre', 'Autre apport']],
};
/** reasons that need a few words to make sense on the report */
export const MOVE_NEEDS_LABEL = ['depense', 'autre'];
export const moveReason = (m: Pick<CashMove, 'kind' | 'reason'>): string => (MOVE_REASONS[m.kind] || []).find(([k]) => k === m.reason)?.[1] || m.reason;
export const moveTitle = (m: CashMove): string => moveReason(m) + (m.label ? ' · ' + m.label : '');

/** the moves of the open (or last) till; one still being sent has no till yet */
export const tillMoves = (st: State): CashMove[] =>
  (st.moves || []).filter(m => !st.shift || m.shiftId == null || m.shiftId === st.shift.id).sort((a, b) => (a.at || 0) - (b.at || 0));

export function movesSum(ms: CashMove[]): { in: number; out: number } {
  let i = 0, o = 0;
  for (const m of ms) if (m.status === 'ok') { if (m.kind === 'in') i += m.amount; else o += m.amount; }
  return { in: i, out: o };
}
