import { HttpError, has, type Ctx, type Rule } from './types.js';
import { stockChanged } from '../stock.js';

const forbid = () => { throw new HttpError(403, 'Action non autorisée pour ce compte'); };

export const alertRule: Rule = {
  prefix: 'alert:',
  async check() { /* any signed-in user */ },
};

/** the till runs the bar too (its « Bar » view), so it can take a drink off sale.
 *  A drink marked by the stock (stockout.ts) comes back only when the stock does. */
export const soldoutRule: Rule = {
  prefix: 'soldout:',
  async check(ctx, _key, before, after) {
    if (!has(ctx.user, 'cuisine', 'bar', 'caisse', 'admin')) forbid();
    const b = before?.value;
    if (!after?.out) {
      if (b?.stock) throw new HttpError(400, (b.name || 'Cette boisson') + ' : stock à 0 au magasin et au bar. Enregistrez l’arrivage dans le stock, elle revient en vente toute seule.');
      // a mark made by hand hid it from the stock check: look again
      ctx.after.push(stockChanged);
      return;
    }
    // only the server says a mark comes from the stock; marking the drink again by hand keeps it so
    const { stock: _stock, ...mark } = after;
    return b?.stock ? { ...mark, stock: true } : mark;
  },
};

const adminOnly = (prefix: string): Rule => ({
  prefix,
  async check(ctx) { if (!has(ctx.user, 'admin')) forbid(); },
});

export const carteRule = adminOnly('carte');
/** removing a table and opening an order on a table take this lock in turn, so neither can slip past the other's check */
export const lockTables = (ctx: Ctx) => ctx.c.query(`SELECT pg_advisory_xact_lock(hashtext('av:floor-tables'))`);

/** a table that still has an open order can't leave the floor plan (the client checks too, but a queued edit may replay later) */
export const floorRule: Rule = {
  prefix: 'floor',
  async check(ctx, _key, before, after) {
    if (!has(ctx.user, 'admin')) forbid();
    const kept = new Set<string>(((after && after.tables) || []).map((t: any) => String(t && t.id)));
    const gone: string[] = ((before && before.value && before.value.tables) || []).map((t: any) => String(t && t.id)).filter((id: string) => !kept.has(id));
    if (!gone.length) return;
    await lockTables(ctx);
    const keys = gone.map(id => 'order:' + id);
    const r = await ctx.c.query('SELECT key FROM entities WHERE key = ANY($1)', [keys]);
    const busy = new Set<string>(r.rows.map((x: any) => x.key));
    for (const k of keys) { const n = ctx.next[k]; if (n) { if (n.deleted) busy.delete(k); else busy.add(k); } }
    if (busy.size) {
      const ids = [...busy].map(k => k.slice('order:'.length)).join(', ');
      throw new HttpError(400, (busy.size > 1 ? 'Les tables ' + ids + ' ont' : 'La table ' + ids + ' a') + ' une commande en cours : encaissez-la ou déplacez-la avant de retirer la table');
    }
  },
};
export const settingsRule = adminOnly('settings');
/** the till's switch that pauses online orders (settings stay admin-only) */
export const onlineRule: Rule = {
  prefix: 'online',
  async check(ctx) { if (!has(ctx.user, 'caisse', 'admin')) forbid(); },
};
export { forbid };
