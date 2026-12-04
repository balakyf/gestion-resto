// Bills as the cashier sees them: waiting (from an order whose bill was asked) or paid on this till.
import { subTotal } from '../../lib/print';
import type { Discount, Order, PaidLine, State } from '../../lib/types';

export interface Bill {
  id: string; src: string; zone: string; w: string | null; g: number; at: number; mode: string; outdated: number;
  status: 'pending' | 'paid' | 'cancelled'; discount: Discount | null; lines: PaidLine[];
  paidAt?: number; recv?: number; change?: number; total?: number; ticket?: number; doc?: 'ticket' | 'invoice';
  invName?: string; invNif?: string; cashier?: string; cancelledBy?: string; cancelReason?: string;
}

export type CashSheet =
  | { k: 'receipt'; id: string; reprint?: boolean } | { k: 'discount' } | { k: 'cancel'; id: string }
  | { k: 'open' } | { k: 'close' } | { k: 'closed'; counted: number; exp: number };

export const totalOf = (b: Bill): number =>
  b.status !== 'pending' && Number.isFinite(b.total) ? b.total! : Math.max(0, subTotal(b) - (b.discount ? b.discount.amount : 0));

export function billOf(tid: string, o: Order, zoneOf: (tid: string) => string): Bill {
  return {
    id: tid, src: tid, w: o.w, g: o.g, at: o.bill!.at, mode: o.bill!.mode, outdated: o.bill!.outdated || 0, status: 'pending', discount: o.discount || null,
    zone: o.kind === 'take' ? 'À emporter · ' + (o.cust ? o.cust.name : '') : o.kind === 'deliv' ? 'Livraison · ' + (o.cust ? o.cust.name : '') : zoneOf(tid),
    lines: o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled').map(l => ({ name: l.name, qty: l.qty, detail: l.detail || '', unit: l.unit }))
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
