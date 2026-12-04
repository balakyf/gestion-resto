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
/** `ref` names this creation: if another tablet took the same number while this one was offline, the order
 *  takes the next free number instead of being lost, and says which number it was meant to have (renumFrom) */
export const createTakeaway = (id: string, w: string, cust: Order['cust'], kind: 'take' | 'deliv' = 'take', fee = 0, ref = newUid()) => (d: State) => {
  if (Object.values(d.orders).some(o => o.ref === ref)) return;
  const now = Date.now();
  const at = d.orders[id] ? nextOrderId(d, kind) : id;
  d.orders[at] = { w, g: 1, at: now, ready: false, bill: null, lines: [], kind, cust, fee, ref, ...(at !== id ? { renumFrom: id, renumAt: now } : {}) };
};

const withOrder = (tid: string, fn: (o: Order, d: State) => void) => (d: State) => { const o = d.orders[tid]; if (o) fn(o, d); };

/** seen by the waiter: the "Prêt" flag on the floor plan goes away */
export const markSeen = (tid: string) => withOrder(tid, o => { if (o.ready) o.ready = false; });

export const setGuests = (tid: string, g: number) => withOrder(tid, o => { o.g = g; });

/** adds to a draft line with the same item, options and note, or adds a new line */
export const addLine = (tid: string, line: Line) => withOrder(tid, o => {
  if (o.lines.some(l => l.uid === line.uid)) return;
  const same = o.lines.find(l => sameDraft(l, line));
  if (same) same.qty += line.qty; else o.lines.push({ ...line });
});

type Like = Pick<Line, 'id' | 'detail' | 'variant' | 'note' | 'unit'> & { qty?: number };
const sameDraft = (l: Line, x: Like) => l.status === 'draft' && l.id === x.id && l.detail === x.detail && l.variant === x.variant && l.note === x.note && l.unit === x.unit;
/** the draft line `uid`, or, when an add made on another screen at the same time was merged into an identical
 *  draft line that kept its own uid, that line */
function draftOf(o: Order, uid: string, like?: Like): { l: Line; merged: boolean } | null {
  const l = o.lines.find(x => x.uid === uid);
  if (l) return l.status === 'draft' ? { l, merged: false } : null;
  const m = like && o.lines.find(x => sameDraft(x, like));
  return m ? { l: m, merged: true } : null;
}

export const bumpLine = (tid: string, uid: string, delta: number, like?: Like) => withOrder(tid, o => {
  const f = draftOf(o, uid, like);
  if (!f) return;
  f.l.qty += delta;
  if (f.l.qty <= 0) o.lines = o.lines.filter(x => x !== f.l);
});

export const setLineNote = (tid: string, uid: string, note: string) => withOrder(tid, o => {
  const l = o.lines.find(x => x.uid === uid);
  if (l && l.status === 'draft') l.note = note;
});

export const removeLine = (tid: string, uid: string, like?: Like) => withOrder(tid, o => {
  const f = draftOf(o, uid, like);
  if (!f) return;
  // a merged line keeps the quantity the other screen added
  if (f.merged && like?.qty && f.l.qty > like.qty) { f.l.qty -= like.qty; return; }
  o.lines = o.lines.filter(x => x !== f.l);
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

/** a QR order: the waiter keeps the lines that can be served (`skip` the others) and sends them to the kitchen
 *  and the bar. On a free table, the first waiter to confirm becomes its waiter. */
export const confirmQr = (id: string, me: string, short: string, skip: number[], g: number) => (d: State) => {
  const e = (d.inbox || []).find(y => y.id === id);
  if (!e || e.status !== 'new' || e.kind !== 'qr') return;
  const cur = d.orders[e.table];
  if (cur && cur.w && cur.w !== me) return;
  const kept = e.lines.map((l, i) => [l, i] as const).filter(([, i]) => !skip.includes(i));
  if (!kept.length) return;
  const now = Date.now(), rnd = 'r' + now;
  e.status = 'confirmed'; e.by = short; e.skip = skip.slice().sort((a, b) => a - b);
  const o: Order = cur || { w: me, g, at: now, ready: false, bill: null, lines: [] };
  if (!o.w) o.w = me;
  for (const [l, i] of kept) {
    if (o.lines.some(x => x.uid === id + '-' + i)) continue;
    o.lines.push({ uid: id + '-' + i, id: l.id, name: l.name, qty: l.qty, status: 'sent', detail: l.detail || '', ...(l.variant !== undefined ? { variant: l.variant } : {}), unit: l.unit || 0, note: l.note || '', dest: l.dest === 'bar' ? 'bar' : 'cuisine', round: rnd, sentAt: now, qr: id });
  }
  if (o.bill) o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + kept.length };
  d.orders[e.table] = o;
  return { kind: 'qr', tid: e.table, text: (cur ? 'Commande QR confirmée et envoyée' : 'Table prise et commande QR envoyée') + ' · Table ' + e.table };
};

export const refuseQr = (id: string, short: string) => (d: State) => {
  const e = (d.inbox || []).find(y => y.id === id);
  if (!e || e.status !== 'new') return;
  e.status = 'refused'; e.by = short;
  return { kind: 'qr', tid: e.table, text: 'Commande QR refusée · Table ' + e.table };
};

/** a call or a bill request from the QR page: a waiter is on the way */
export const inboxDone = (id: string, short: string) => (d: State) => {
  const e = (d.inbox || []).find(y => y.id === id);
  if (!e || e.status !== 'new') return;
  e.status = 'done'; e.doneBy = short;
  return { kind: 'call', tid: e.table, text: (e.kind === 'bill' ? 'Addition demandée depuis le QR' : 'Appel serveur') + ' · Table ' + e.table };
};
