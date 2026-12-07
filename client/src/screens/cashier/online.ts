// Online delivery orders at the till. A customer's order waits as an alert of kind 'web' until the cashier has
// called them: accepting turns it into a normal delivery order (L-00x) whose lines go to the kitchen and the bar.
import type { EventInput } from '../../lib/store';
import type { Alert, Line, Order, State } from '../../lib/types';
import { nextOrderId } from '../tablet/actions';

/** delivery fees the cashier picks from (also used by the tablet's new delivery sheet) */
export const FEES = [500, 1000, 1500, 2000];

const webAlert = (d: State, id: string) => (d.inbox || []).find(y => y.id === id && y.kind === 'web');

/** one change: the delivery order with the kept lines, sent; the alert confirmed. Pressed twice or replayed, it
 *  finds the alert already handled (or its order already made) and does nothing. */
export const acceptWeb = (id: string, me: string, short: string, fee: number, skip: number[]) => (d: State): EventInput | void => {
  const e = webAlert(d, id);
  if (!e || e.status !== 'new') return;
  if (Object.values(d.orders).some(o => o.web === id)) return;
  const kept = e.lines.map((l, i) => [l, i] as const).filter(([, i]) => !skip.includes(i));
  if (!kept.length) return;
  const now = Date.now(), round = 'r' + now;
  const lines: Line[] = kept.map(([l, i]) => ({
    uid: id + '-' + i, id: l.id, name: l.name, qty: l.qty, status: 'sent', detail: l.detail || '',
    ...(l.variant !== undefined ? { variant: l.variant } : {}), unit: l.unit || 0, note: l.note || '',
    dest: l.dest === 'bar' ? 'bar' : 'cuisine', round, sentAt: now,
  }));
  const tid = nextOrderId(d, 'deliv');
  const o: Order = { w: me, g: 1, at: now, ready: false, bill: { mode: 'counter', at: now }, lines, kind: 'deliv', cust: { ...(e.cust || { name: '' }), ...(e.note ? { note: e.note } : {}) }, fee, web: id };
  d.orders[tid] = o;
  e.status = 'confirmed'; e.by = short; e.order = tid; e.fee = fee; e.skip = skip.slice().sort((a, b) => a - b);
  return { kind: 'web', tid, text: 'Commande en ligne acceptée · Livraison ' + tid };
};

export const refuseWeb = (id: string, short: string) => (d: State): EventInput | void => {
  const e = webAlert(d, id);
  if (!e || e.status !== 'new') return;
  e.status = 'refused'; e.by = short;
  return { kind: 'web', text: 'Commande en ligne refusée · ' + (e.cust?.name || '') };
};

/** the rider has left: the customer's page shows « En route » */
export const markOut = (tid: string, at = Date.now()) => (d: State): EventInput | void => {
  const o = d.orders[tid];
  if (!o || !o.web || o.out) return;
  o.out = at;
  return { kind: 'web', tid, text: 'Parti en livraison · Livraison ' + tid };
};

export const setPaused = (paused: boolean, short: string) => (d: State): EventInput => {
  d.online = { paused, by: short, at: Date.now() };
  return { kind: 'web', text: paused ? 'Commandes en ligne en pause' : 'Commandes en ligne ouvertes' };
};

/** online orders waiting for the cashier's call, oldest first */
export const waitingWeb = (st: State): Alert[] => (st.inbox || []).filter(x => x.kind === 'web' && x.status === 'new').sort((a, b) => a.at - b.at);

/** what the till shows on an online delivery's bill: where to go, whom to call, the customer's note */
export const deliveryInfo = (o: Order | undefined): { tel: string; addr: string; landmark: string; note: string } | null =>
  o && o.web ? { tel: o.cust?.tel || '', addr: o.cust?.addr || '', landmark: o.cust?.landmark || '', note: o.cust?.note || '' } : null;

/** items the kitchen or the bar marked unavailable on an online delivery: the cashier calls the customer (tablets
 *  never see these orders) */
export const unavailForTill = (st: State): Alert[] =>
  (st.inbox || []).filter(x => x.kind === 'unavail' && x.status === 'new' && !!st.orders[x.table]?.web).sort((a, b) => a.at - b.at);

export const unavailDone = (id: string, short: string) => (d: State): EventInput | void => {
  const e = (d.inbox || []).find(y => y.id === id && y.kind === 'unavail');
  if (!e || e.status !== 'new') return;
  e.status = 'done'; e.doneBy = short;
  return { kind: 'web', tid: e.table, text: 'Client prévenu · article indisponible · Livraison ' + e.table };
};
