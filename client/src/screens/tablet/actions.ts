// What a waiter can do, written as changes to the shared state. Each one looks the order up again in the
// state it is given, because it is played again on the server's latest copy before it is sent.
import type { Line, Order, State, Item, Dest, Resa, ResaStatus } from '../../lib/types';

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

// ---------- split, transfer, merge, hand over ----------

/** the next free bill split off a table: E4-B, E4-C… (ids with a dash are not tables of the floor plan) */
export function splitId(st: State, tid: string): string {
  const root = tid.replace(/-[B-Z]$/, '');
  for (const c of 'BCDEFGHIJKLMNOPQRSTUVWXYZ') if (!st.orders[root + '-' + c]) return root + '-' + c;
  return root + '-' + Date.now().toString(36).slice(-4).toUpperCase();
}
/** the table a split bill belongs to: E4-B → E4 */
export const rootOf = (tid: string): string => tid.replace(/-[B-Z]$/, '');

/** lines a waiter can move: sent to the kitchen or the bar, not cancelled */
export const movable = (o: Order): Line[] => o.lines.filter(l => l.status !== 'draft' && l.status !== 'cancelled');

/** where a move ended: the bill it went to, or nothing when it could not be done */
export type MoveResult = { to: string; n: number } | null;

/**
 * Moves `picks` (line uid → how many) from `from` to the bill `to`: a table of this waiter, a free table, or a
 * new bill split off this one when `to` is null. Part of a line becomes a line of its own, « <uid>~<suffix> »,
 * which the server accepts as long as the parts add up. Both bills lose their bill request: the totals changed.
 */
export const moveLines = (from: string, picks: Record<string, number>, to: string | null, me: string, out: { r: MoveResult }) => (d: State) => {
  out.r = null;
  const src = d.orders[from];
  if (!src || src.w !== me) return;
  const dest = to ?? splitId(d, from);
  if (dest === from) return;
  const tgt0 = d.orders[dest];
  if (tgt0 && tgt0.w !== me) return;
  const moved: Line[] = [];
  for (const [uid, want] of Object.entries(picks)) {
    const l = src.lines.find(x => x.uid === uid);
    if (!l || l.status === 'draft' || l.status === 'cancelled') continue;
    const n = Math.min(Math.floor(want), l.qty);
    if (n <= 0) continue;
    if (n === l.qty) { src.lines = src.lines.filter(x => x !== l); moved.push(l); }
    else { l.qty -= n; moved.push({ ...l, uid: l.uid + '~' + Math.random().toString(36).slice(2, 6), qty: n }); }
  }
  if (!moved.length) return;
  const now = Date.now();
  const tgt = tgt0 || (d.orders[dest] = { w: me, g: 1, at: now, ready: false, bill: null, lines: [], ...(src.kind ? { kind: src.kind, cust: src.cust } : {}) });
  tgt.lines.push(...moved);
  if (moved.some(l => l.status === 'ready')) tgt.ready = true;
  src.bill = null; tgt.bill = null;
  if (!src.lines.length && !src.fee && !src.discount) delete d.orders[from];
  const n = moved.reduce((a, l) => a + l.qty, 0);
  out.r = { to: dest, n };
  return { kind: 'move', tid: dest, text: n + (n > 1 ? ' articles' : ' article') + ' de ' + from + ' vers ' + (to ? to : 'une nouvelle addition ' + dest) };
};

/** a whole table to a free table (transfer) or onto another of this waiter's tables (merge) */
export const moveTable = (from: string, to: string, me: string, out: { r: MoveResult }) => (d: State) => {
  out.r = null;
  const src = d.orders[from], tgt = d.orders[to];
  if (!src || src.w !== me || from === to || src.discount) return;
  const now = Date.now();
  if (!tgt) {
    d.orders[to] = { ...src, bill: null, movedFrom: from, movedAt: now, movedBy: me };
  } else {
    if (tgt.w !== me || tgt.kind || src.kind) return;
    tgt.lines.push(...src.lines);
    tgt.g += src.g;
    tgt.ready = tgt.ready || src.ready;
    tgt.bill = null;
  }
  delete d.orders[from];
  for (const x of d.inbox || []) if (x.table === from && x.status === 'new') x.table = to;
  out.r = { to, n: src.lines.reduce((a, l) => a + l.qty, 0) };
  return { kind: 'move', tid: to, text: tgt ? 'Table ' + from + ' regroupée avec ' + to : 'Table ' + from + ' transférée en ' + to };
};

/** end of shift: this waiter's open tables go to a colleague, who is told on their tablet */
export const handOver = (tids: string[], to: string, me: string, label: string) => (d: State) => {
  const now = Date.now(), done: string[] = [];
  for (const t of tids) {
    const o = d.orders[t];
    if (!o || o.w !== me) continue;
    o.w = to; o.passBy = me; o.passAt = now;
    done.push(t);
  }
  if (!done.length) return;
  return { kind: 'handover', text: (done.length > 1 ? done.length + ' tables confiées à ' : 'Table ' + done[0] + ' confiée à ') + label + ' : ' + done.join(', ') };
};

// ---------- reservations ----------

/** a day as AAAA-MM-JJ, `offset` days from today, on this device's clock */
export function dayKey(offset = 0, now = Date.now()): string {
  const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export const saveResa = (r: Resa) => (d: State) => {
  d.resa ||= {};
  d.resa[r.id] = r;
  return { kind: 'resa', tid: r.table, text: 'Réservation · ' + r.name + ' · ' + r.n + ' pers. · Table ' + r.table + ' · ' + r.day + ' ' + r.at };
};

const RESA_TEXT: Record<ResaStatus, string> = { upcoming: 'remise à venir', seated: 'clients installés', noshow: 'clients absents', cancelled: 'annulée' };
export const setResaStatus = (id: string, status: ResaStatus) => (d: State) => {
  const r = d.resa?.[id];
  if (!r || r.status === status) return;
  r.status = status;
  return { kind: 'resa', tid: r.table, text: 'Réservation ' + r.name + ' · Table ' + r.table + ' · ' + RESA_TEXT[status] };
};

/** today's reservation still to come on a table, if any (the earliest) */
export function resaToday(st: State, tid: string, now = Date.now()): Resa | null {
  const today = dayKey(0, now);
  return Object.values(st.resa || {}).filter(r => r.day === today && r.table === tid && r.status === 'upcoming').sort((a, b) => a.at.localeCompare(b.at))[0] || null;
}
