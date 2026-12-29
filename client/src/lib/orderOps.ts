// What the back office and the till share about live orders: cancellation requests waiting, cancelling a whole order,
// and the words that tell the other screens who acted. Pure functions, tested; the screens call getStore().update.
import type { EventInput } from './store';
import type { Line, Order, State } from './types';
import { money } from './format';
import { billTotal } from './money';
import { orderTitle } from './refs';

export type Approval = { tid: string; o: Order; l: Line };

/** cancellation requests waiting for a decision, oldest first */
export function approvalsOf(st: State): Approval[] {
  const out: Approval[] = [];
  for (const [tid, o] of Object.entries(st.orders || {})) for (const l of o.lines) if (l.status === 'cancelReq') out.push({ tid, o, l });
  return out.sort((x, y) => (x.l.reqAt || 0) - (y.l.reqAt || 0));
}
/** a request made again after a refusal is a new one; a table that moves keeps its requests */
export const approvalId = (a: Approval): string => a.l.uid + '@' + (a.l.reqAt || 0);
/** the requests not seen before; none on the first look (`seen` null), so opening the screen does not ring */
export const freshApprovals = (seen: Set<string> | null, list: Approval[]): Approval[] => (seen ? list.filter(a => !seen.has(approvalId(a))) : []);

/** the till signs its changes with `till`; without it, the manager made them */
export const actorOf = (till?: boolean): string => (till ? 'la caisse' : 'le manager');

/** what « Annuler toute la commande » takes away: every line still counted, drafts included */
export const liveLines = (o: Order): Line[] => o.lines.filter(l => l.status !== 'cancelled');

/** Cancels a whole order: it goes away, the table is free, and a 'void' record tells the kitchen, the bar and the waiter.
 *  `uids` are the live lines shown when the person confirmed: if the order changed meanwhile, nothing happens. */
export const voidOrder = (tid: string, uids: string[], reason: string, by: string, till: boolean, now: number) => (d: State): EventInput | void => {
  const o = d.orders[tid];
  if (!o) return;
  const live = liveLines(o);
  if (live.length !== uids.length || live.some(l => !uids.includes(l.uid))) return;
  const total = billTotal(o), sent = live.filter(l => l.status !== 'draft');
  delete d.orders[tid];
  d.inbox = (d.inbox || []).concat([{
    id: 'v' + now, kind: 'void', table: tid, to: o.w || null, at: now, status: 'done', by, till, title: orderTitle(tid, o),
    // `todo`: not ready yet, so the kitchen or the bar must stop
    lines: sent.map(l => ({ id: l.id, qty: l.qty, name: l.name, detail: l.detail, dest: l.dest, todo: l.status !== 'served' && l.status !== 'ready' && l.prev !== 'served' && l.prev !== 'ready' })),
  }]);
  if (!sent.length) return { kind: 'mgr', tid, text: 'Commande fermée sans article · ' + orderTitle(tid, o) };
  return { kind: 'mgr', tid, text: 'Commande annulée · ' + orderTitle(tid, o) + ' · ' + money(total) + ' · ' + reason + ' · ' + sent.map(l => l.qty + ' × ' + l.name + (l.status === 'served' ? ' (servi)' : '')).join(', ') };
};

/** what the waiter reads when their cancellation requests were decided */
export function decisions(before: Order, after: Order): string[] {
  const out: string[] = [];
  for (const l of before.lines) {
    if (l.status !== 'cancelReq') continue;
    const n = after.lines.find(x => x.uid === l.uid);
    if (!n || n.status === 'cancelReq') continue;
    out.push('Annulation ' + (n.status === 'cancelled' ? 'acceptée' : 'refusée') + ' par ' + actorOf(after.mgrTill) + ' · ' + l.qty + ' × ' + l.name);
  }
  return out;
}
