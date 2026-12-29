// What the manager changes on live orders (the till too, from its « Commandes » view), the menu, the team and the floor, as changes to the shared state.
import { getStore } from '../../lib/store';
import { toast } from '../../lib/toast';
import { orderTitle } from '../../lib/refs';
import { voidOrder } from '../../lib/orderOps';
import type { Carte, Floor, Item, Order, State } from '../../lib/types';

const me = () => getStore().me?.short || '';
/** the till acts here without being the manager: its changes are signed « la caisse » on the other screens */
const isTill = () => { const a = getStore().me?.access || []; return a.includes('caisse') && !a.includes('admin'); };

/** Every change to an order: flags the bill as outdated, stamps mgrAt so the waiter's tablet is told, logs it.
 *  `fn` returns false to do nothing, or 'nobill' when the bill does not change. Returns whether it applied. */
export function mgrUpdate(tid: string, fn: (o: Order, d: State, now: number) => false | 'nobill' | void, text: string | ((o: Order) => string)): boolean {
  let ok = false;
  getStore().update(d => {
    const o = d.orders[tid], now = Date.now();
    if (!o) return;
    const r = fn(o, d, now);
    if (r === false) return;
    ok = true; o.mgrAt = now; o.mgrTill = isTill();
    if (o.bill && r !== 'nobill') o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + 1 };
    return { kind: 'mgr', tid, text: typeof text === 'function' ? text(o) : text };
  });
  return ok;
}

export function decide(tid: string, uid: string, accept: boolean, who: (id: string | null) => string): void {
  let item = '', waiter = '';
  const done = mgrUpdate(tid, (o, _d, now) => {
    const l = o.lines.find(x => x.uid === uid);
    if (!l || l.status !== 'cancelReq') return false;
    item = l.qty + ' × ' + l.name; waiter = who(o.w);
    if (accept) { Object.assign(l, { status: 'cancelled', by: me(), cancelledAt: now, till: isTill() }); return; }
    l.status = l.prev || 'prep'; l.refused = true;
    return 'nobill';
  }, o => (accept ? 'Annulation acceptée · ' : 'Annulation refusée · ') + item + ' · ' + orderTitle(tid, o));
  if (done) toast(accept ? 'Annulation acceptée · ' + waiter + ', la cuisine ou le bar et la caisse sont prévenus' : 'Annulation refusée · l’article reste sur l’addition');
}

export function lineOp(tid: string, uid: string, kind: 'plus' | 'minus' | 'remove', reason = ''): void {
  let label = '';
  const done = mgrUpdate(tid, (o, _d, now) => {
    const l = o.lines.find(x => x.uid === uid);
    if (!l) return false;
    if (kind === 'plus') {
      if (l.status === 'sent') { l.qty += 1; l.mgrEdit = true; l.till = isTill(); }
      else o.lines.push({ ...l, uid: 'm' + now, qty: 1, status: 'sent', round: 'm' + now, sentAt: now, acceptedAt: null, readyAt: null, mgrAdd: true, mgrEdit: false, till: isTill(), qr: null });
      label = '+1 ' + l.name;
    } else if (kind === 'minus' && l.qty > 1) {
      l.qty -= 1; l.mgrEdit = true; l.till = isTill();
      o.lines.push({ ...l, uid: 'm' + now, qty: 1, status: 'cancelled', reason, by: me(), cancelledAt: now, mgrEdit: false });
      label = '−1 ' + l.name + ' (' + reason + ')';
    } else {
      Object.assign(l, { status: 'cancelled', reason, by: me(), cancelledAt: now, till: isTill() });
      label = 'Retiré : ' + l.qty + ' × ' + l.name + ' (' + reason + ')';
    }
  }, o => label + ' · ' + orderTitle(tid, o));
  if (done) toast(label + ' · cuisine, bar, tablette et caisse à jour');
}

export function addItem(tid: string, it: Item, dest: 'cuisine' | 'bar', detail: string, unit: number, variant?: string): void {
  mgrUpdate(tid, (o, _d, now) => {
    const same = o.lines.find(l => l.mgrAdd && l.status === 'sent' && l.id === it.id && l.detail === detail && l.variant === variant && l.unit === unit && now - (l.sentAt || 0) < 120000);
    if (same) same.qty += 1;
    else o.lines.push({ uid: 'm' + now, id: it.id, name: it.name, qty: 1, status: 'sent', detail, ...(variant !== undefined ? { variant } : {}), unit, note: '', dest, round: 'm' + now, sentAt: now, mgrAdd: true, till: isTill() });
  }, o => 'Ajouté : 1 × ' + it.name + (detail ? ' (' + detail + ')' : '') + ' · ' + orderTitle(tid, o));
  toast(it.name + ' ajouté · envoyé ' + (dest === 'bar' ? 'au bar' : 'en cuisine'));
}

export function setWaiter(tid: string, w: string, who: (id: string | null) => string): void {
  let prev: string | null = null;
  const done = mgrUpdate(tid, o => { if (o.w === w) return false; prev = o.w; o.w = w; return 'nobill'; },
    o => orderTitle(tid, o) + ' confiée à ' + who(w) + (prev ? ' (avant : ' + who(prev) + ')' : ''));
  if (done) toast(who(w) + ' sert maintenant ' + orderTitle(tid, getStore().state.orders[tid]));
}

export function moveTable(tid: string, to: string): boolean {
  let ok = false;
  getStore().update(d => {
    const o = d.orders[tid];
    if (!o || d.orders[to]) return;
    d.orders[to] = o; delete d.orders[tid];
    o.mgrAt = Date.now(); o.mgrTill = isTill(); delete o.movedBy; o.movedFrom = tid; o.movedAt = o.mgrAt; ok = true;
    for (const x of d.inbox || []) if (x.table === tid && x.status === 'new') x.table = to;
    return { kind: 'mgr', tid: to, text: 'Table ' + tid + ' déplacée vers ' + to };
  });
  if (ok) toast('Table ' + tid + ' déplacée vers ' + to + ' · cuisine, bar, tablette et caisse à jour');
  return ok;
}

/** « Annuler toute la commande »: `uids` are the lines the person saw when confirming */
export function cancelOrder(tid: string, uids: string[], reason: string): void {
  const title = orderTitle(tid, getStore().state.orders[tid]);
  getStore().update(voidOrder(tid, uids, reason, me(), isTill(), Date.now()), { onDone: () => toast(title + (uids.length ? ' annulée' : ' fermée') + ' · la table est libre') });
}

export const setGuests = (tid: string, delta: number) =>
  mgrUpdate(tid, x => { if (x.g + delta < 1) return false; x.g += delta; return 'nobill'; }, x => 'Couverts : ' + x.g + ' · ' + orderTitle(tid, x));

/** the menu is frozen and shared: it is copied, changed, and replaced as a whole */
export function saveCarte(fn: (c: Carte, d: State) => false | void, text: string, onDone?: () => void): void {
  getStore().update(d => {
    const c: Carte = structuredClone({ cats: d.carte.cats, items: d.carte.items });
    if (fn(c, d) === false) return;
    d.carte = c;
    return { kind: 'menu', text };
  }, onDone ? { onDone } : undefined);
}

export function saveFloor(fn: (f: Floor) => false | void, text: string, onDone?: () => void): void {
  getStore().update(d => {
    const f: Floor = structuredClone(d.floor || { zones: [], tables: [] });
    f.zones ||= []; f.tables ||= [];
    if (fn(f) === false) return;
    d.floor = f;
    return { kind: 'floor', text };
  }, onDone ? { onDone } : undefined);
}

// temporary passwords: three words a waiter can remember, never shown again once the sheet closes
const rnd = (n: number) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; };
const WORDS = ['bissap', 'baobab', 'koliko', 'akpan', 'ademe', 'gboma', 'tilapia', 'sodabi', 'fufu', 'piron', 'kluiklui', 'ablo', 'yovo', 'mango', 'gari', 'agouti'];
export const genPw = (): string => WORDS[rnd(16)] + '-' + WORDS[rnd(16)] + '-' + String(rnd(10000)).padStart(4, '0');
export const genPin = (): string => String(1000 + rnd(9000));
