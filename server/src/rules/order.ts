import { HttpError, has, type Ctx, type Current, type Rule } from './types.js';
import { forbid, lockTables } from './basic.js';
import type { User } from '../auth.js';
import { deductLines, stockChanged } from '../stock.js';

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

async function checkLines(ctx: Ctx, before: any, after: any) {
  const u = ctx.user;
  const prev = new Map<string, Line>(((before?.lines || []) as Line[]).map(l => [String(l.uid), l]));
  const canCancel = has(u, 'cuisine', 'bar') || u.perms.includes('annul');
  let carte: Awaited<ReturnType<typeof loadCarte>> | null = null;
  const seen = new Set<string>();
  for (const l of after.lines as Line[]) {
    if (!l || typeof l !== 'object') bad('Commande invalide');
    if (!isInt(l.qty, 1)) bad('Quantité invalide');
    if (!isInt(l.unit, 0)) bad('Prix invalide');
    if (l.variant !== undefined && (typeof l.variant !== 'string' || l.variant.length > 200)) bad('Commande invalide');
    const uid = String(l.uid);
    seen.add(uid);
    const p = prev.get(uid);
    if (p && p.status !== 'draft') {
      if (FIXED.some(f => !same(p[f], l[f]))) forbid();
      if (l.status !== p.status) {
        if (p.status === 'cancelled' || l.status === 'draft') forbid();
        if (l.status === 'cancelled' && !canCancel) forbid();
      }
      continue;
    }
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
  for (const [uid, p] of prev) if (!seen.has(uid) && p.status !== 'draft') forbid();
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
    const lines = (before?.value?.lines || []) as { status?: string }[];
    if (has(u, 'tablette') && lines.every(l => l.status === 'draft')) return;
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
  const mgr = await managerOf(ctx);
  if (!mgr) {
    await checkLines(ctx, old, after);
    if (old && old.w && !same(old.w, after.w) && !u.perms.includes('modif')) forbid();
    if (old && !same(old.fee || 0, after.fee || 0)) forbid();
  }
  if (!same(old?.discount, after.discount) && after.discount) {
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
