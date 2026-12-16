// Stock: articles in three places (magasin, bar, cuisine), read from /api/stock and reloaded when the server says it changed.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api';
import { onLive } from './store';

export type Loc = 'mag' | 'bar' | 'cui';
export interface Pack { unit: string; n: number }
export interface Article {
  id: string; name: string; cat: string; sup: string; unit: string;
  /** bought by: casier de 12 */
  buy: Pack | null;
  /** served by the glass: a bottle holds n cl */
  use: { unit: 'cl'; n: number } | null;
  /** purchase cost of one stock unit, F */
  cost: number;
  min: Record<Loc, number>;
  /** v: taken out at each sale · i: checked by count */
  track: 'v' | 'i';
  active: boolean;
  qty: Record<Loc, number>;
  /** deposit (consigne) per crate or pack, F */
  dep?: { n: number } | null;
}
export interface Move { id: string; at: number; type: string; art: string; loc: Loc; qty: number; cost: number; by: string; ref: string }
export interface TransferLine { art: string; ask: number; sent?: number; recv?: number }
export interface Transfer {
  id: string; status: 'requested' | 'sent' | 'received'; at: number; by: string; to: 'bar' | 'cui'; lines: TransferLine[];
  sentBy?: string; sentAt?: number; recvBy?: string; recvAt?: number;
}
export interface Count { id: string; loc: Loc; at: number; who: string; n: number; gaps: number; value: number }
export interface StockData { arts: Article[]; transfers: Transfer[]; counts: Count[] }
/** a menu item's fiche technique: [article, quantity] per sale, in cl for articles served by the glass */
export type Ing = [string, number];
export interface Recipe { base: Ing[]; v?: Record<string, Ing[]> }

export const LOCS: [Loc, string][] = [['mag', 'Magasin'], ['bar', 'Bar'], ['cui', 'Cuisine']];
export const locName = (l: string): string => ({ mag: 'Magasin', bar: 'Bar', cui: 'Cuisine' } as Record<string, string>)[l] || l;
export const STOCK_CATS: [string, string][] = [
  ['bieres', 'Bières'], ['sucreries', 'Sucreries & eaux'], ['spiritueux', 'Spiritueux & vins'], ['bar_ing', 'Ingrédients bar'],
  ['viandes', 'Viandes & poissons'], ['epicerie', 'Épicerie'], ['frais', 'Fruits & légumes'], ['energie', 'Gaz & charbon'], ['autres', 'Autres'],
];
export const catName = (id: string): string => STOCK_CATS.find(c => c[0] === id)?.[1] || id;
export const UNITS = ['btl', 'brique', 'pièce', 'kg', 'L', 'botte', 'sac', 'bouteille'];
export const GLASS_UNITS = ['btl', 'brique', 'bouteille'];
export const BUYS: [string, string][] = [['', 'À l’unité'], ['casier', 'Casier'], ['carton', 'Carton'], ['pack', 'Pack'], ['sac', 'Sac'], ['bidon', 'Bidon'], ['régime', 'Régime']];
export const WHY: Record<'in' | 'out', [string, string][]> = {
  out: [['casse', 'Casse'], ['perime', 'Périmé ou abîmé'], ['repas', 'Repas du personnel'], ['offert', 'Offert']],
  in: [['reception', 'Réception fournisseur'], ['marche', 'Achat au marché'], ['retour', 'Retour en stock']],
};
/** movement type → label and pill colour */
export const MT: Record<string, [string, string]> = {
  vente: ['Vente', 'bar'], reception: ['Réception', 'ok'], marche: ['Achat marché', 'ok'], retour: ['Retour', 'ok'], ouverture: ['Stock de départ', 'ok'],
  envoi: ['Envoi', 'gray'], transfert: ['Transfert reçu', 'gray'], ecart: ['Écart transfert', 'warn'], inventaire: ['Inventaire', 'warn'],
  casse: ['Casse', 'bad'], perime: ['Périmé', 'bad'], repas: ['Repas personnel', 'cui'], offert: ['Offert', 'cui'],
};

// ---------- quantities ----------
export const r3 = (n: number): number => Math.round(n * 1000) / 1000;
const PL: Record<string, string> = { 'pièce': 'pièces', botte: 'bottes', brique: 'briques', bouteille: 'bouteilles', sac: 'sacs', casier: 'casiers', carton: 'cartons', pack: 'packs', bidon: 'bidons', 'régime': 'régimes' };
export const unitPl = (u: string, v: number): string => (v >= 2 && PL[u] ? PL[u] : u);
export const fmtN = (n: number): string => String(Math.round(Math.abs(n) * 100) / 100).replace('.', ',');
export const num = (x: string | number | null | undefined): number => { const v = parseFloat(String(x ?? '').replace(',', '.').replace(/\s/g, '')); return Number.isFinite(v) ? v : 0; };

/** 30 → « 2 casiers + 6 btl », 2.5 (70 cl) → « 2 btl + 35 cl », 1.5 kg → « 1,5 kg » */
export function qtyText(a: Pick<Article, 'unit' | 'buy' | 'use'>, q: number): string {
  const neg = q < -1e-6, v = Math.abs(q), s = neg ? '−' : '';
  if (a.use) {
    const b = Math.floor(v + 1e-6), r = Math.round((v - b) * a.use.n);
    return s + (b || !r ? b + ' ' + unitPl(a.unit, b) : '') + (r ? (b ? ' + ' : '') + r + ' cl' : '');
  }
  if (a.buy && a.buy.n > 1 && Math.abs(v - Math.round(v)) < 1e-6 && v >= a.buy.n) {
    const c = Math.floor(v / a.buy.n), r = Math.round(v - c * a.buy.n);
    return s + c + ' ' + unitPl(a.buy.unit, c) + (r ? ' + ' + r + ' ' + unitPl(a.unit, r) : '');
  }
  return s + fmtN(v) + ' ' + unitPl(a.unit, v);
}

/** how a quantity is typed: packs and units, bottles and cl, or one number */
export type EntryKind = 'pack' | 'cl' | 'one';
export const entryKind = (a: Pick<Article, 'buy' | 'use'>, counting = false): EntryKind =>
  counting && a.use ? 'cl' : a.buy && a.buy.n > 1 ? 'pack' : a.use ? 'cl' : 'one';
export type Entry = { a: string; b: string };
export const emptyEntry: Entry = { a: '', b: '' };
/** the quantity typed, in stock units; null when nothing is typed */
export function entryValue(a: Pick<Article, 'buy' | 'use'>, e: Entry | undefined, counting = false): number | null {
  if (!e || (e.a.trim() === '' && e.b.trim() === '')) return null;
  const k = entryKind(a, counting);
  return r3(k === 'pack' ? num(e.a) * a.buy!.n + num(e.b) : k === 'cl' ? num(e.a) + num(e.b) / a.use!.n : num(e.a));
}

export const isLow = (a: Article, l: Loc): boolean => (a.min[l] || 0) > 0 && (a.qty[l] || 0) < a.min[l];
export const totalQty = (a: Article): number => (a.qty.mag || 0) + (a.qty.bar || 0) + (a.qty.cui || 0);
/** « à acheter »: the whole stock (magasin + bar + cuisine) is under the buy threshold, stored in min.mag */
export const toBuy = (a: Article): boolean => (a.min.mag || 0) > 0 && totalQty(a) < a.min.mag;
/** « à transférer »: the bar or the kitchen is under its own threshold and the magasin still has some */
export const toMove = (a: Article): boolean => (a.qty.mag || 0) > 0 && (isLow(a, 'bar') || isLow(a, 'cui'));
/** what to order, in stock units: enough to reach twice the buy threshold on the whole stock, by whole packs; 0 when nothing is needed */
export function buyQty(a: Article): number {
  if (!toBuy(a)) return 0;
  const pack = a.buy && a.buy.n > 1 ? a.buy.n : 1;
  return Math.max(1, Math.ceil(r3(a.min.mag * 2 - totalQty(a)) / pack)) * pack;
}
export const packText = (a: Article): string => (a.buy ? a.buy.unit + ' de ' + a.buy.n : a.use ? a.unit + ' de ' + a.use.n + ' cl' : 'à l’unité · ' + a.unit);

// ---------- loading ----------
type Snap = { data: StockData | null; error: string; version: number };
let snap: Snap = { data: null, error: '', version: 0 };
const subs = new Set<() => void>();
let unLive: (() => void) | null = null, loading: Promise<void> | null = null, again = false, timer: ReturnType<typeof setTimeout> | undefined;

function set(p: Partial<Snap>) { snap = { ...snap, ...p }; subs.forEach(f => f()); }

/** reloads the stock; calls made while a load runs are folded into one more load */
export function reloadStock(): Promise<void> {
  if (loading) { again = true; return loading; }
  loading = (async () => {
    const r = await api('GET', '/api/stock');
    if (r.status === 200 && r.data) set({ data: r.data as StockData, error: '', version: snap.version + 1 });
    // access taken away while the page is open: quantities and costs leave the screen
    else if (r.status === 403) set({ data: null, error: 'Ce compte n’a pas accès au stock.' });
    else if (!snap.data) set({ error: 'Stock injoignable, vérifiez le réseau.' });
  })().finally(() => { loading = null; if (again) { again = false; void reloadStock(); } });
  return loading;
}

function subscribe(f: () => void): () => void {
  subs.add(f);
  if (!unLive) unLive = onLive(t => { if (t !== 'stock' && t !== 'hello') return; clearTimeout(timer); timer = setTimeout(() => void reloadStock(), 250); });
  // first screen, or a screen opened again after a failed load
  if (!snap.data && !loading) void reloadStock();
  return () => { subs.delete(f); };
}
const get = () => snap;

/** the stock, kept up to date live */
export function useStock(): Snap {
  return useSyncExternalStore(subscribe, get);
}

export const newRid = (): string => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);

/** a write that got no answer: it may or may not be recorded, so it is sent again, as it was, before any other */
export type Unsure = { key: string; path: string; body: string };
const UNSURE = 'av-stock-unsure';
const readUnsure = (): Unsure[] => { try { const v = JSON.parse(localStorage.getItem(UNSURE) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeUnsure = (l: Unsure[]) => { try { if (l.length) localStorage.setItem(UNSURE, JSON.stringify(l)); else localStorage.removeItem(UNSURE); } catch { /* private mode */ } };
let unsure: Unsure[] = typeof localStorage === 'undefined' ? [] : readUnsure();
const keep = (l: Unsure[]) => { unsure = l; writeUnsure(l); };

/** FNV-1a, enough to tell two payloads apart */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

/** no answer, or the proxy gave up waiting: the server may have recorded it */
const lost = (status: number) => status === 0 || status === 502 || status === 503 || status === 504;
/** an answer that does not say what became of a write sent before: signed out (the only check made before the request
 *  id), or a server error. Only a success or a refusal of the write itself settles it. */
const undecided = (status: number) => lost(status) || status === 401 || status >= 500;

async function send(u: Unsure): Promise<{ status: number; data: any }> {
  let status = 0, data: any = null;
  try {
    const r = await fetch('/api/stock' + u.path, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-request-id': u.key }, body: u.body });
    status = r.status;
    try { data = await r.json(); } catch { /* empty */ }
  } catch { /* network */ }
  return { status, data };
}

export const NO_ANSWER = 'Pas de réponse du serveur : vérifiez le réseau et réessayez, ce ne sera pas enregistré deux fois.';
export const EARLIER_DONE = 'Une saisie restée sans réponse vient d’être enregistrée. Vérifiez le stock avant de refaire celle-ci.';
export const EARLIER_WAITING = 'Une saisie précédente attend encore la réponse du serveur : vérifiez le réseau et réessayez.';
export const SIGNED_OUT = 'Session expirée : reconnectez-vous. La saisie restée sans réponse sera vérifiée avant toute autre.';

/**
 * POST to the stock API; reloads the stock when it worked. `rid` names the action, and the request id sent
 * also names the payload: sent again unchanged after a lost answer, the server recognises it and records
 * nothing twice; changed, it is a new action. A write that got no answer is kept (across reloads too) and
 * sent again, unchanged, before any other: if it turns out recorded, the new one is held back for a check.
 */
export async function stockPost(path: string, body: unknown, rid: string): Promise<{ ok: true; data: any } | { ok: false; error: string }> {
  const json = JSON.stringify(body ?? {});
  const me: Unsure = { key: (rid.slice(0, 40) + '.' + hash(path + '\u0000' + json)).slice(0, 80), path, body: json };
  let earlier = false;
  for (const u of unsure.filter(x => x.key !== me.key)) {
    const r = await send(u);
    if (undecided(r.status)) return { ok: false, error: r.status === 401 ? SIGNED_OUT : EARLIER_WAITING };
    keep(unsure.filter(x => x.key !== u.key));
    if (r.status === 200) earlier = true;
  }
  if (earlier) { await reloadStock(); return { ok: false, error: EARLIER_DONE }; }
  const r = await send(me);
  const was = unsure.some(x => x.key === me.key);
  if (lost(r.status) || (was && undecided(r.status))) {
    if (!was) keep(unsure.concat(me));
    return { ok: false, error: r.status === 401 ? SIGNED_OUT : NO_ANSWER };
  }
  keep(unsure.filter(x => x.key !== me.key));
  if (r.status === 200) { await reloadStock(); return { ok: true, data: r.data }; }
  return { ok: false, error: (r.data && r.data.error) || 'Erreur du serveur' };
}

/** movements matching a filter, reloaded whenever the stock changes */
export function useMoves(q: { art?: string; loc?: string; group?: string; limit?: number }, skip = false): { moves: Move[] | null } {
  const { version } = useStock();
  const [moves, setMoves] = useState<Move[] | null>(null);
  const key = JSON.stringify(q);
  useEffect(() => {
    if (skip) return;
    let live = true;
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '' && v !== 'all') p.set(k, String(v));
    void api('GET', '/api/stock/moves?' + p.toString()).then(r => { if (live && r.status === 200) setMoves(r.data.moves); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version, skip]);
  return { moves };
}

// ---------- recipes ----------
const ingsOf = (x: unknown): Ing[] => (Array.isArray(x) ? x.filter(e => Array.isArray(e) && typeof e[0] === 'string' && Number(e[1]) > 0).map(e => [e[0], Number(e[1])] as Ing) : []);
export function readRecipe(r: unknown): Recipe {
  const o = (r && typeof r === 'object' ? r : {}) as { base?: unknown; v?: Record<string, unknown> };
  const v: Record<string, Ing[]> = {};
  if (o.v && typeof o.v === 'object') for (const [k, x] of Object.entries(o.v)) v[k] = ingsOf(x);
  return { base: ingsOf(o.base), v };
}
/** the cost of one portion, F */
export const recipeCost = (ings: Ing[], arts: Article[]): number =>
  ings.reduce((t, [id, q]) => { const a = arts.find(x => x.id === id); return t + (a ? (a.use ? q / a.use.n : q) * a.cost : 0); }, 0);
