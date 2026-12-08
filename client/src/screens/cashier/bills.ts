// Bills as the cashier sees them: waiting (from an order whose bill was asked) or paid on this till.
import { subTotal } from '../../lib/print';
import type { CashMove, Discount, Order, PaidLine, PayMethod, State, TabOwner, TabPay } from '../../lib/types';

export interface Bill {
  id: string; src: string; zone: string; w: string | null; g: number; at: number; mode: string; outdated: number;
  status: 'pending' | 'paid' | 'cancelled'; discount: Discount | null; lines: PaidLine[];
  paidAt?: number; recv?: number; change?: number; total?: number; ticket?: number; doc?: 'ticket' | 'invoice';
  invName?: string; invNif?: string; cashier?: string; cancelledBy?: string; cancelReason?: string;
  method?: PayMethod | 'tab'; ref?: string; op?: string; onTab?: TabOwner; client?: string;
}

export type CashSheet =
  | { k: 'receipt'; id: string; reprint?: boolean } | { k: 'discount' } | { k: 'cancel'; id: string }
  | { k: 'open' } | { k: 'close' } | { k: 'closed'; counted: number; exp: number }
  | { k: 'moves'; kind?: 'out' | 'in' } | { k: 'moveCancel'; id: string }
  | { k: 'tabs'; forBill?: string } | { k: 'tab'; id: string } | { k: 'client'; forBill?: string; pick?: boolean } | { k: 'pickClient' };

export const totalOf = (b: Bill): number =>
  b.status !== 'pending' && Number.isFinite(b.total) ? b.total! : Math.max(0, subTotal(b) - (b.discount ? b.discount.amount : 0));

export function billOf(tid: string, o: Order, zoneOf: (tid: string) => string): Bill {
  return {
    id: tid, src: tid, w: o.w, g: o.g, at: o.bill!.at, mode: o.bill!.mode, outdated: o.bill!.outdated || 0, status: 'pending', discount: o.discount || null,
    zone: o.kind === 'take' ? 'À emporter · ' + (o.cust ? o.cust.name : '') : o.kind === 'deliv' ? 'Livraison · ' + (o.cust ? o.cust.name : '') : zoneOf(tid),
    lines: o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled').map(l => ({ name: l.name, qty: l.qty, detail: l.detail || '', ...(l.variant !== undefined ? { variant: l.variant } : {}), unit: l.unit }))
      .concat(o.fee ? [{ name: 'Frais de livraison', qty: 1, detail: '', unit: o.fee }] : []),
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

// ---- how the till was paid: cash in the drawer, and what does not go in it ----
export const methodOf = (b: Pick<Bill, 'method'>): PayMethod | 'tab' => b.method || 'cash';

/** the debts settled on the open (or last) till */
export const tillTabPays = (st: State): TabPay[] => (st.tabpays || []).filter(t => !st.shift || t.shiftId == null || t.shiftId === st.shift.id);

export interface TillSums { cash: number; momo: number; card: number; tab: number; tabCash: number; tabMomo: number; tabCard: number }
/** sales by payment method (cancelled tickets left out) and tabs settled, for the header, the closing and the Z report */
export function tillSums(paid: Bill[], tabpays: TabPay[]): TillSums {
  const s: TillSums = { cash: 0, momo: 0, card: 0, tab: 0, tabCash: 0, tabMomo: 0, tabCard: 0 };
  for (const b of paid) if (b.status === 'paid') s[methodOf(b)] += totalOf(b);
  for (const t of tabpays) { if (t.method === 'momo') s.tabMomo += t.amount; else if (t.method === 'card') s.tabCard += t.amount; else s.tabCash += t.amount; }
  return s;
}
