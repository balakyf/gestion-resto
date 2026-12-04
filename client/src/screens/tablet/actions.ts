// What a waiter can do, written as changes to the shared state. Each one looks the order up again in the
// state it is given, because it is played again on the server's latest copy before it is sent.
import type { Line, Order, State, Item, Dest } from '../../lib/types';

let seq = 0;
const prefix = Math.random().toString(36).slice(2, 6);
export const newUid = (): string => prefix + Date.now().toString(36).slice(-4) + (++seq);

export function makeLine(it: Item, dest: Dest, qty: number, detail: string, unit: number, note: string, variant?: string): Line {
  return { uid: newUid(), id: it.id, name: it.name, qty, status: 'draft', detail: detail || '', ...(variant !== undefined ? { variant } : {}), unit: unit || it.price, note: note || '', dest };
}

/** a free table: the waiter takes it with the number of guests */
export const openTable = (tid: string, w: string, g: number) => (d: State) => {
  if (d.orders[tid]) return;
  d.orders[tid] = { w, g, at: Date.now(), ready: false, bill: null, lines: [] };
};

/** a takeaway or delivery order gets the next number of its kind (A-001, L-001) */
export function nextOrderId(st: State, kind: 'take' | 'deliv'): string {
  const pre = kind === 'take' ? 'A-' : 'L-';
  const used = Object.keys(st.orders || {}).concat((st.paid || []).map(b => b.src || '')).filter(x => x.indexOf(pre) === 0).map(x => parseInt(x.slice(2), 10) || 0);
  return pre + String(Math.max(0, ...used) + 1).padStart(3, '0');
}
export const createTakeaway = (id: string, w: string, cust: Order['cust'], kind: 'take' | 'deliv' = 'take', fee = 0) => (d: State) => {
  if (d.orders[id]) return;
  d.orders[id] = { w, g: 1, at: Date.now(), ready: false, bill: null, lines: [], kind, cust, fee };
};

const withOrder = (tid: string, fn: (o: Order, d: State) => void) => (d: State) => { const o = d.orders[tid]; if (o) fn(o, d); };

/** seen by the waiter: the "Prêt" flag on the floor plan goes away */
export const markSeen = (tid: string) => withOrder(tid, o => { if (o.ready) o.ready = false; });

export const setGuests = (tid: string, g: number) => withOrder(tid, o => { o.g = g; });

/** adds to a draft line with the same item, options and note, or adds a new line */
export const addLine = (tid: string, line: Line) => withOrder(tid, o => {
  const same = o.lines.find(l => l.status === 'draft' && l.id === line.id && l.detail === line.detail && l.variant === line.variant && l.note === line.note && l.unit === line.unit);
  if (same) same.qty += line.qty; else o.lines.push({ ...line });
});

export const bumpLine = (tid: string, uid: string, delta: number) => withOrder(tid, o => {
  const l = o.lines.find(x => x.uid === uid);
  if (!l || l.status !== 'draft') return;
  l.qty += delta;
  if (l.qty <= 0) o.lines = o.lines.filter(x => x.uid !== uid);
});

export const setLineNote = (tid: string, uid: string, note: string) => withOrder(tid, o => {
  const l = o.lines.find(x => x.uid === uid);
  if (l && l.status === 'draft') l.note = note;
});

export const removeLine = (tid: string, uid: string) => withOrder(tid, o => {
  o.lines = o.lines.filter(x => !(x.uid === uid && x.status === 'draft'));
});

/** one send splits the order to the kitchen and the bar screens */
export const sendDrafts = (tid: string, uids: string[], title: string) => (d: State) => {
  const o = d.orders[tid];
  if (!o) return;
  const rnd = 'r' + Date.now(), now = Date.now();
  let n = 0;
  for (const l of o.lines) if (l.status === 'draft' && uids.includes(l.uid)) { l.status = 'sent'; l.round = rnd; l.sentAt = now; n += l.qty; }
  if (!n) return;
  if (o.bill) o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + n };
  return { kind: 'send', tid, text: 'Commande envoyée · ' + title };
};

export const markServed = (tid: string) => withOrder(tid, o => {
  for (const l of o.lines) if (l.status === 'ready') l.status = 'served';
  o.ready = false;
});

export const requestCancel = (tid: string, uid: string, reason: string) => withOrder(tid, o => {
  const l = o.lines.find(x => x.uid === uid);
  if (!l || ['draft', 'cancelled', 'cancelReq'].includes(l.status)) return;
  l.prev = l.status; l.status = 'cancelReq'; l.reason = reason; l.reqAt = Date.now();
});

/** `at` names this request, so the screen can tell whether its own bill was recorded */
export const askBill = (tid: string, mode: 'print' | 'tablet', at = Date.now()) => withOrder(tid, o => {
  if (o.lines.some(l => l.status === 'draft')) return;
  o.bill = { mode, at };
});

/** leaving a table that never got an item frees it again */
export const dropIfEmpty = (tid: string, w: string) => (d: State) => {
  const o = d.orders[tid];
  if (o && o.w === w && !o.lines.length) delete d.orders[tid];
};

export const alertDone = (id: string, by: string, tid: string) => (d: State) => {
  const e = (d.inbox || []).find(y => y.id === id);
  if (!e || e.status !== 'new') return;
  e.status = 'done'; e.doneBy = by;
  return { kind: 'call', tid, text: 'Client prévenu · article indisponible · Table ' + tid };
};
