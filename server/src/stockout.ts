// Drinks out of stock leave the menu by themselves. When the articles of a drink's recipe are at 0 in the store
// (magasin) and at 0 at the bar, its record `soldout:<id>` is written with `stock: true`: the tablets, the QR menu
// and the website then refuse it, exactly as when the bar marks it by hand. It is deleted once some stock is back.
// Only drinks: a dish's recipe is made of ingredients whose stock is counted too roughly to stop its sale.
import type { FastifyInstance } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser } from './auth.js';
import { announce, onApplied, type Applied } from './applied.js';
import { currentShiftId } from './till.js';
import { onStockChange, recipeOf } from './stock.js';

type Db = Pick<Client, 'query'>;
type Art = { n: number; per: number };

/** the menu without its photos, which make up nearly all of its size */
const loadCarte = async (c: Db): Promise<any> => (await c.query(`SELECT jsonb_build_object('cats', value->'cats', 'items',
  (SELECT jsonb_agg(i - 'photo' ORDER BY o) FROM jsonb_array_elements(value->'items') WITH ORDINALITY t(i, o))) AS value FROM entities WHERE key = 'carte'`)).rows[0]?.value || {};
const sizesOf = (it: any): string[] => (it.groups || []).filter((g: any) => g?.variant).flatMap((g: any) => (g.choices || []).map((x: any) => String(x[0])));
/** the drinks on sale */
function drinks(carte: any): any[] {
  const barCats = new Set((carte.cats || []).filter((x: any) => x?.dest === 'bar').map((x: any) => x.id));
  return (carte.items || []).filter((it: any) => it && barCats.has(it.cat) && it.active !== false && !it.removed);
}

/** what the store and the bar hold of each article (`n`, in stock units; `per` cl in one unit when served by the glass) */
async function inStock(c: Db): Promise<Map<string, Art>> {
  // what the store sent and the bar has not received yet is in neither place, but it is not gone
  const way = new Map<string, number>();
  for (const r of (await c.query(`SELECT record FROM stock_transfers WHERE status = 'sent' AND record->>'to' = 'bar'`)).rows) {
    for (const l of r.record.lines || []) way.set(l.art, (way.get(l.art) || 0) + (Number(l.sent) || 0));
  }
  // each place counts from 0: a store at −12 (a count not made yet) does not hide the bottles at the bar
  return new Map((await c.query(`SELECT id, qty_mag, qty_bar, record->'use'->>'n' AS per FROM stock_articles WHERE active`)).rows
    .map((a: any) => [a.id, { n: Math.max(0, Number(a.qty_mag)) + Math.max(0, Number(a.qty_bar)) + (way.get(a.id) || 0), per: Number(a.per) || 1 }]));
}

/** the drinks on the menu that nothing is left of: id → name */
async function emptyDrinks(c: Db): Promise<Map<string, string>> {
  const carte = await loadCarte(c), left = await inStock(c);
  const out = new Map<string, string>();
  for (const it of drinks(carte)) {
    const sizes = sizesOf(it);
    // a drink sold in several sizes stays on sale while one of them can be served
    const recipes = sizes.length ? sizes.map(s => recipeOf(it, '', s)) : [recipeOf(it, '')];
    if (recipes.every(r => r.some(([art]) => left.has(art) && left.get(art)!.n <= 0))) out.set(String(it.id), String(it.name));
  }
  return out;
}

type Line = { uid?: unknown; id?: unknown; name?: unknown; qty?: unknown; unit?: unknown; detail?: unknown; variant?: unknown; dest?: unknown; status?: unknown };
/** what order lines take of each article, in stock units */
function needOf(items: any[], lines: Line[], left: Map<string, Art>): Map<string, number> {
  const need = new Map<string, number>();
  for (const l of lines) {
    if (l?.dest !== 'bar') continue;
    for (const [art, q] of recipeOf(items.find(i => i?.id === l.id), String(l.detail || ''), l.variant, l.unit)) {
      const a = left.get(art);
      if (a) need.set(art, (need.get(art) || 0) + q * Number(l.qty) / a.per);
    }
  }
  return need;
}

/** the stock less what is ordered on every table and has not left it yet (it leaves when served, or when paid) */
async function freeStock(c: Db, items: any[]): Promise<Map<string, Art>> {
  const left = await inStock(c);
  const open: Line[] = (await c.query(`SELECT l FROM entities, jsonb_array_elements(CASE WHEN jsonb_typeof(value->'lines') = 'array' THEN value->'lines' ELSE '[]'::jsonb END) l
    WHERE key LIKE 'order:%' AND l->>'dest' = 'bar' AND l->>'status' NOT IN ('draft', 'cancelled')
      AND NOT EXISTS (SELECT 1 FROM stock_sold s WHERE s.line = l->>'uid')`)).rows.map((r: any) => r.l);
  for (const [art, n] of needOf(items, open, left)) left.get(art)!.n -= n;
  return left;
}
const EPS = 1e-6;
/** how many of a drink can still be served; null when the stock does not follow it */
function servings(recipe: [string, number][], free: Map<string, Art>): number | null {
  const ns = recipe.filter(([art]) => free.has(art)).map(([art, q]) => { const a = free.get(art)!; return Math.floor(a.n * a.per / q + EPS); });
  return ns.length ? Math.max(0, Math.min(...ns)) : null;
}

/** for the waiters' screens: drink id (or « id|size ») → how many can still be ordered */
export async function drinksLeft(c: Db): Promise<Record<string, number>> {
  const carte = await loadCarte(c), free = await freeStock(c, carte.items || []), out: Record<string, number> = {};
  for (const it of drinks(carte)) {
    const sizes = sizesOf(it);
    for (const s of sizes.length ? sizes : [undefined]) {
      const n = servings(recipeOf(it, '', s), free);
      if (n !== null) out[s === undefined ? it.id : it.id + '|' + s] = n;
    }
  }
  return out;
}

/** new drinks beyond what is left: « Pils : il en reste 2 », or null when all can be served */
export async function shortDrink(c: Db, lines: Line[]): Promise<string | null> {
  if (!lines.some(l => l?.dest === 'bar')) return null;
  const items: any[] = (await loadCarte(c)).items || [], free = await freeStock(c, items);
  for (const [art, n] of needOf(items, lines, free)) {
    if (n <= free.get(art)!.n + EPS) continue;
    const l = lines.find(x => x.dest === 'bar' && recipeOf(items.find(i => i?.id === x.id), String(x.detail || ''), x.variant, x.unit).some(([a]) => a === art))!;
    const k = servings(recipeOf(items.find(i => i?.id === l.id), String(l.detail || ''), l.variant, l.unit), free);
    return l.name + (k ? ' : il en reste ' + k : ' : il n’en reste plus');
  }
  return null;
}

export function stockoutRoutes(app: FastifyInstance): void {
  app.get('/api/stock/left', { preHandler: requireUser }, async () => ({ left: await drinksLeft(pool) }));
}

/** brings the automatic « épuisé » marks in line with the stock and tells every screen */
export async function syncStockOut(): Promise<void> {
  const done: Applied = { set: {}, del: [] };
  await tx(async c => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('av:stockout'))`);
    const empty = await emptyDrinks(c), shift = await currentShiftId(c), now = Date.now();
    const marked = new Map<string, any>((await c.query(`SELECT key, value FROM entities WHERE key LIKE 'soldout:%'`)).rows.map((r: any) => [r.key.slice('soldout:'.length), r.value]));
    const log = (text: string) => c.query('INSERT INTO activity_log(staff_id, who, kind, text, shift_id) VALUES (NULL, $1, $2, $3, $4)', ['Stock', 'menu', text, shift]);
    for (const id of [...new Set([...empty.keys(), ...marked.keys()])].sort()) {
      const key = 'soldout:' + id, m = marked.get(id);
      if (empty.has(id) && !m) {
        const value = { out: true, at: now, by: 'Stock', station: 'bar', name: empty.get(id)!, stock: true };
        const r = await c.query(`INSERT INTO entities(key, value, rev, updated_at) VALUES ($1, $2, nextval('rev_seq'), now()) ON CONFLICT (key) DO NOTHING RETURNING rev`, [key, JSON.stringify(value)]);
        if (!r.rows[0]) continue;
        done.set[key] = { value, rev: Number(r.rows[0].rev) };
        await log(value.name + ' épuisé · stock à 0');
      } else if (m?.stock && !empty.has(id)) {
        const r = await c.query(`DELETE FROM entities WHERE key = $1 AND value->>'stock' = 'true' RETURNING key`, [key]);
        if (!r.rows[0]) continue;
        done.del.push(key);
        await log((m.name || id) + ' de retour en vente · stock réapprovisionné');
      }
    }
  });
  if (done.del.length || Object.keys(done.set).length) announce(done);
}

const run = () => { syncStockOut().catch(e => console.error('stockout', e)); };
onStockChange(run);
// a recipe or a drink changed on the menu
onApplied(a => { if ('carte' in a.set) run(); });
