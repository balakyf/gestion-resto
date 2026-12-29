// Kitchen and bar tickets: one per round sent by a waiter, for one station. Read by the kitchen and bar screens
// and by the backup printing (bons imprimés) on those screens or at the cashier.
import type { Dest, State } from './types';

export type Status = 'new' | 'prep' | 'ready';
export interface TLine {
  uid: string; id: string; name: string; qty: number;
  /** price of one, sides included */
  unit: number; detail: string; note: string; variant?: string; take: boolean;
  cancelled: boolean; unavail: boolean; req: boolean; mgrAdd: boolean; mgrEdit: boolean; till: boolean; sent: boolean; ready: boolean;
  /** each dish has its own timer: from when it was sent to when the cook ticked it ready */
  sentAt: number; readyAt: number | null;
}
export interface Ticket {
  id: string; tid: string; status: Status; w: string | null; take: boolean; deliv: boolean; qr: boolean; cust: string;
  sentAt: number; acceptedAt: number; readyAt: number; lines: TLine[];
}

/** the station's tickets, one per round of an order */
export function tickets(st: State, station: Dest): Ticket[] {
  const out: Ticket[] = [];
  for (const [tid, o] of Object.entries(st.orders || {})) {
    const groups: Record<string, typeof o.lines> = {};
    for (const l of o.lines) {
      if (l.dest !== station || l.status === 'draft' || l.status === 'served') continue;
      (groups[l.round || 'r0'] ||= []).push(l);
    }
    for (const [k, all] of Object.entries(groups)) {
      const live = all.filter(l => l.status !== 'cancelled');
      if (!live.length) continue;
      const status: Status = live.some(l => l.status === 'sent') ? 'new' : live.some(l => l.status !== 'ready') ? 'prep' : 'ready';
      const sentAt = live[0].sentAt || o.at;
      out.push({
        id: tid + '|' + k, tid, status, w: o.w, take: o.kind === 'take' || o.kind === 'deliv', deliv: o.kind === 'deliv', qr: live.some(l => !!l.qr), cust: o.cust ? o.cust.name : '',
        sentAt, acceptedAt: live.map(l => l.acceptedAt).find(Boolean) || sentAt, readyAt: live.every(l => l.readyAt) ? Math.max(...live.map(l => l.readyAt || 0)) : Date.now(),
        lines: all.map(l => ({
          uid: l.uid, id: l.id, name: l.name, qty: l.qty, unit: l.unit || 0, detail: l.detail || '', note: l.note || '', variant: l.variant, take: !!l.take, cancelled: l.status === 'cancelled', unavail: !!l.unavail,
          req: l.status === 'cancelReq', mgrAdd: !!l.mgrAdd, mgrEdit: !!l.mgrEdit, till: !!l.till, sent: l.status === 'sent', ready: l.status === 'ready',
          sentAt: l.sentAt || sentAt, readyAt: l.status === 'ready' ? l.readyAt || null : null,
        })),
      });
    }
  }
  return out;
}


/** the kind shown on a kitchen ticket: « Livraison · Afi », « À emporter · Kofi », « Commande QR · Terrasse », or the zone */
export const kindOf = (t: Ticket, zone: string): string =>
  t.deliv ? 'Livraison' + (t.cust ? ' · ' + t.cust : '')
    : t.take ? 'À emporter' + (t.cust ? ' · ' + t.cust : '')
    : t.qr ? 'Commande QR' + (zone ? ' · ' + zone : '') : zone;
