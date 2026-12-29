import { HttpError, has, type Ctx, type Current, type Rule } from './types.js';
import { forbid, lockTables } from './basic.js';
import type { User } from '../auth.js';
import { deductLines, stockChanged } from '../stock.js';
import { shortDrink } from '../stockout.js';

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const bad = (m: string) => { throw new HttpError(400, m); };
const isInt = (n: unknown, min: number) => typeof n === 'number' && Number.isInteger(n) && n >= min;
/** fields of a line that are fixed once it has left the tablet */
const FIXED = ['id', 'name', 'qty', 'unit', 'detail', 'variant', 'dest'] as const;

type Item = { id: string; name: string; cat: string; price: number; groups?: { variant?: boolean; choices?: [string, number][] }[] };
type Line = { uid?: string; id?: string; name?: string; qty?: unknown; unit?: unknown; dest?: string; status?: string; detail?: string; variant?: unknown };

/** every price the tablet can compute for an item: the item price or one variant price, plus any set of add-ons */
export function pricesOf(it: Item): Set<number> {
  const groups = it.groups || [];
  const bases = new Set<number>([Number(it.price) || 0]);
  let sums = new Set<number>([0]);
  for (const g of groups) for (const [, p] of g.choices || []) {
    const v = Number(p) || 0;
    if (g.variant) bases.add(v);
    else if (v && sums.size < 4096) sums = new Set([...sums, ...[...sums].map(s => s + v)]);
  }
  const out = new Set<number>();
  for (const b of bases) for (const s of sums) out.add(b + s);
  return out;
}

async function loadCarte(ctx: Ctx): Promise<{ items: Item[]; cats: { id: string; dest?: string }[] }> {
  const r = await ctx.c.query(`SELECT value FROM entities WHERE key = 'carte'`);
  const v = r.rows[0]?.value || {};
  return { items: v.items || [], cats: v.cats || [] };
}

/** the person acting with full rights: the signed-in manager, or a manager whose password came with the change */
async function managerOf(ctx: Ctx): Promise<User | null> {
  if (has(ctx.user, 'admin')) return ctx.user;
  if (!ctx.cs.auth?.user) return null;
  const m = await ctx.authUser();
  return m && has(m, 'admin') ? m : null;
}

/** a part of a line split between two bills: « <uid of the line it came from>~<suffix> » */
const parentOf = (uid: string): string | null => (uid.includes('~') ? uid.slice(0, uid.lastIndexOf('~')) : null);

type Moves = { ok: Set<string>; error: HttpError | null };
const movesCache = new WeakMap<Ctx, Promise<Moves>>();

/**
 * Lines that leave one bill for another in this changeset (split, transfer, merge). Taken together, the lines
 * an item became must keep its item, price and status, and add up to its quantity; a waiter moves them only
 * between tables they serve. `ok` lists the line ids so accounted for; `error` is why the move is refused.
 */
function movesOf(ctx: Ctx): Promise<Moves> {
  let p = movesCache.get(ctx);
  if (!p) { p = computeMoves(ctx); movesCache.set(ctx, p); }
  return p;
}

async function computeMoves(ctx: Ctx): Promise<Moves> {
  const keys = [...ctx.touched].filter(k => k.startsWith('order:'));
  const prev = new Map<string, { l: Line; key: string }>(), next = new Map<string, { l: Line; key: string }>();
  for (const k of keys) for (const l of (ctx.current[k]?.value?.lines || []) as Line[]) if (l && typeof l === 'object') prev.set(String(l.uid), { l, key: k });
  const out: Moves = { ok: new Set(), error: null };
  for (const k of keys) {
    const v = ctx.next[k];
    if (!v || v.deleted || !v.value || !Array.isArray(v.value.lines)) continue;
    for (const l of v.value.lines as Line[]) {
      if (!l || typeof l !== 'object') continue;
      const uid = String(l.uid);
      if (next.has(uid)) { out.error = new HttpError(400, 'Commande invalide : article en double'); return out; }
      next.set(uid, { l, key: k });
    }
  }
  const pieces = new Map<string, string[]>();
  for (const uid of next.keys()) {
    const parent = prev.has(uid) ? null : parentOf(uid);
    if (parent && prev.has(parent)) pieces.set(parent, [...(pieces.get(parent) || []), uid]);
  }
  const mgr = has(ctx.user, 'admin', 'caisse') || ctx.user.perms.includes('modif');
  const owner = (k: string, after: boolean) => (after ? ctx.next[k]?.value?.w : ctx.current[k]?.value?.w);
  const refuse = () => { out.error = new HttpError(403, 'Action non autorisée pour ce compte'); return out; };
  const sold: [string, string[]][] = [];
  for (const [uid, { l: p, key }] of prev) {
    if (p.status === 'draft') continue;
    const same0 = next.get(uid), kids = pieces.get(uid) || [];
    if (!kids.length && (!same0 || same0.key === key)) continue; // not moved: checked with its own order
    const group = (same0 ? [same0] : []).concat(kids.map(k => next.get(k)!));
    let qty = 0;
    for (const g of group) {
      if (g.l.status !== p.status || FIXED.some(f => f !== 'qty' && !same(p[f], g.l[f])) || !isInt(g.l.qty, 1)) return refuse();
      qty += g.l.qty as number;
      if (!mgr && g.key !== key && (owner(key, false) !== ctx.user.id || owner(g.key, true) !== ctx.user.id)) return refuse();
    }
    if (qty !== p.qty) return refuse();
    out.ok.add(uid);
    for (const k of kids) out.ok.add(k);
    if (kids.length) sold.push([uid, kids]);
  }
  // a split line that already left the stock: its new parts have left it too
  for (const [uid, kids] of sold) {
    await ctx.c.query('INSERT INTO stock_sold(line) SELECT unnest($1::text[]) WHERE EXISTS (SELECT 1 FROM stock_sold WHERE line = $2) ON CONFLICT DO NOTHING', [kids, uid]);
  }
  return out;
}

/** a table goes to a colleague who works on the tablet */
async function canServe(ctx: Ctx, id: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !id) return false;
  const r = await ctx.c.query('SELECT record, status FROM staff WHERE id = $1', [id]);
  const row = r.rows[0];
  return !!row && row.status === 'active' && Array.isArray(row.record?.access) && row.record.access.includes('tablette');
}

async function checkLines(ctx: Ctx, before: any, after: any) {
  const u = ctx.user;
  const moves = await movesOf(ctx);
  if (moves.error) throw moves.error;
  const prev = new Map<string, Line>(((before?.lines || []) as Line[]).map(l => [String(l.uid), l]));
  const till = has(u, 'caisse');
  const canCancel = has(u, 'cuisine', 'bar', 'caisse') || u.perms.includes('annul');
  // the till lowers a quantity only by leaving the rest on the order as cancelled: per item, taken off minus left as cancelled
  const cut = new Map<string, number>();
  const cutBy = (l: Line, n: number) => { const k = JSON.stringify(FIXED.filter(f => f !== 'qty').map(f => l[f] ?? null)); cut.set(k, (cut.get(k) || 0) + n); };
  let carte: Awaited<ReturnType<typeof loadCarte>> | null = null;
  const seen = new Set<string>();
  for (const l of after.lines as Line[]) {
    if (!l || typeof l !== 'object') bad('Commande invalide');
    if (!isInt(l.qty, 1)) bad('Quantité invalide');
    if (!isInt(l.unit, 0)) bad('Prix invalide');
    if (l.variant !== undefined && (typeof l.variant !== 'string' || l.variant.length > 200)) bad('Commande invalide');
    const uid = String(l.uid);
    seen.add(uid);
    if (moves.ok.has(uid)) continue;
    const p = prev.get(uid);
    if (p && p.status !== 'draft') {
      if (FIXED.some(f => f !== 'qty' && !same(p[f], l[f]))) forbid();
      if (p.qty !== l.qty) {
        const less = (p.qty as number) - (l.qty as number);
        // more of a dish only while the kitchen or the bar has not accepted it
        if (!till || p.status === 'cancelled' || (less < 0 && (p.status !== 'sent' || l.status !== 'sent'))) forbid();
        if (less > 0) cutBy(p, less);
      }
      if (l.status !== p.status) {
        if (p.status === 'cancelled' || l.status === 'draft') forbid();
        if (l.status === 'cancelled' && !canCancel) forbid();
      }
      continue;
    }
    if (till && !p && l.status === 'cancelled') { cutBy(l, -(l.qty as number)); continue; }
    if (l.status !== 'draft' && l.status !== 'sent') forbid();
    if (p && FIXED.every(f => same(p[f], l[f]))) continue;
    carte ||= await loadCarte(ctx);
    const it = carte.items.find(i => i.id === l.id);
    if (!it) bad('Article absent de la carte : ' + (l.name || l.id));
    if (l.name !== it!.name) bad('Article modifié : ' + it!.name);
    const dest = carte.cats.find(c => c.id === it!.cat)?.dest === 'bar' ? 'bar' : 'cuisine';
    if ((l.dest === 'bar' ? 'bar' : 'cuisine') !== dest) bad('Article modifié : ' + it!.name);
    if (!pricesOf(it!).has(l.unit as number)) bad('Prix de ' + it!.name + ' différent de la carte');
  }
  for (const [uid, p] of prev) if (!seen.has(uid) && p.status !== 'draft' && !moves.ok.has(uid)) forbid();
  if ([...cut.values()].some(n => n !== 0)) forbid();
}

/** a table moved as a whole by the till keeps the discount the manager gave it */
function carriedDiscount(ctx: Ctx, after: any): boolean {
  if (!has(ctx.user, 'caisse') || typeof after.movedFrom !== 'string') return false;
  const from = 'order:' + after.movedFrom, old = ctx.current[from]?.value;
  if (!old || !ctx.next[from]?.deleted || !same(old.discount, after.discount)) return false;
  const uids = new Set((after.lines as Line[]).map(l => String(l.uid)));
  return ((old.lines || []) as Line[]).every(l => uids.has(String(l.uid)));
}

/** a waiter cannot send a drink that ran out, nor more bottles than are left. The till runs the bar and sees the bottles,
 *  so it is not stopped here. */
async function checkStockOut(ctx: Ctx, before: any, after: any) {
  if (!has(ctx.user, 'tablette') || has(ctx.user, 'caisse', 'admin')) return;
  const moves = await movesOf(ctx);
  const prev = new Map<string, Line>(((before?.lines || []) as Line[]).map(l => [String(l.uid), l]));
  const now = (after.lines as Line[]).filter(l => l.status === 'sent' && !moves.ok.has(String(l.uid)) && (prev.get(String(l.uid))?.status ?? 'draft') === 'draft');
  if (!now.length) return;
  const r = await ctx.c.query(`SELECT value->>'name' AS name FROM entities WHERE key = ANY($1) AND value->>'stock' = 'true' ORDER BY key`, [now.map(l => 'soldout:' + l.id)]);
  if (r.rows.length) bad(r.rows.map((x: any) => x.name).join(', ') + (r.rows.length > 1 ? ' épuisés' : ' épuisé') + ' : retirez-le de la commande, puis renvoyez');
  if (!now.some(l => l.dest === 'bar')) return;
  // two tables asking for the last bottles are checked one after the other
  await ctx.c.query(`SELECT pg_advisory_xact_lock(hashtext('av:last-drinks'))`);
  const short = await shortDrink(ctx.c, now);
  if (short) bad(short + '. Corrigez la commande, puis renvoyez');
}

/** « Table E4 », « À emporter A-003 »: how stock movements name the order a sale came from */
export const orderRef = (tid: string, o: any) => (o?.kind === 'take' ? 'À emporter ' : o?.kind === 'deliv' ? 'Livraison ' : 'Table ') + tid;

/** lines that have just been marked ready (or served straight away) leave the station's stock */
async function deductReady(ctx: Ctx, key: string, before: Current, after: any) {
  if (!after || !Array.isArray(after.lines)) return;
  const prev = new Map<string, string | undefined>(((before?.value?.lines || []) as Line[]).map(l => [String(l?.uid), l?.status]));
  const done = (s: unknown) => s === 'ready' || s === 'served';
  const now = (after.lines as Line[]).filter(l => l && done(l.status) && !done(prev.get(String(l.uid))));
  if (now.length && await deductLines(ctx.c, now, ctx.user, orderRef(key.slice('order:'.length), after))) ctx.after.push(stockChanged);
}

export const orderRule: Rule = {
  prefix: 'order:',
  async check(ctx, key, before, after) {
    const replaced = await checkOrder(ctx, key, before, after);
    await deductReady(ctx, key, before, replaced === undefined ? after : replaced);
    return replaced;
  },
};

async function checkOrder(ctx: Ctx, key: string, before: Current, after: any): Promise<any | void> {
  const u = ctx.user;
  if (!has(u, 'tablette', 'cuisine', 'bar', 'caisse', 'admin')) forbid();
  if (after === undefined) {
    if (has(u, 'caisse', 'admin')) return;
    const lines = (before?.value?.lines || []) as Line[];
    // a waiter closes a table that was never sent, or whose lines all went to another bill in this change
    const moves = await movesOf(ctx);
    // the kitchen or bar drops a phone order it created and never sent
    const mine = has(u, 'tablette') || (has(u, 'cuisine', 'bar') && before?.value?.w === u.id);
    if (mine && !moves.error && lines.every(l => l.status === 'draft' || moves.ok.has(String(l.uid)))) return;
    forbid();
  }
  if (!after || typeof after !== 'object' || !Array.isArray(after.lines)) throw new HttpError(400, 'Commande invalide');
  if (!before) {
    // a new order on a dining table (takeaways and bills sent back to the till carry a '-') needs that table on the floor plan
    const tid = key.slice('order:'.length);
    if (!tid.includes('-')) {
      await lockTables(ctx);
      const f = await ctx.c.query(`SELECT value FROM entities WHERE key = 'floor'`);
      const tables = f.rows[0]?.value?.tables;
      if (Array.isArray(tables) && !tables.some((t: any) => t && String(t.id) === tid)) bad('La table ' + tid + ' n’existe plus sur le plan de salle');
    }
  }
  if (after.fee !== undefined && after.fee !== null && !isInt(after.fee, 0)) bad('Frais de livraison invalides');
  const uids = after.lines.map((l: Line) => String(l?.uid));
  if (new Set(uids).size !== uids.length) bad('Commande invalide : article en double');
  const old = before?.value;
  await movesOf(ctx); // also for the manager: the stock must know about split lines
  const mgr = await managerOf(ctx);
  if (!mgr) {
    await checkLines(ctx, old, after);
    await checkStockOut(ctx, old, after);
    // only someone allowed to change another waiter's table reassigns it, or the till or the waiter handing over their own table, to a colleague on the tablet
    if (old && old.w && !same(old.w, after.w) && !u.perms.includes('modif') && !((old.w === u.id || has(u, 'caisse')) && await canServe(ctx, after.w))) forbid();
    if (old && !same(old.fee || 0, after.fee || 0)) forbid();
  }
  if (!same(old?.discount, after.discount) && after.discount && !carriedDiscount(ctx, after)) {
    let by = u;
    if (!u.perms.includes('remise')) {
      if (!ctx.cs.auth?.user) throw new HttpError(403, 'Mot de passe du manager requis');
      const m = await ctx.authUser('remise');
      if (!m) throw new HttpError(403, 'Mot de passe du manager incorrect');
      by = m;
    }
    return { ...after, discount: { ...after.discount, by: by.short } };
  }
}
