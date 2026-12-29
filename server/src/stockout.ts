// Drinks out of stock leave the menu by themselves. When the articles of a drink's recipe are at 0 in the store
// (magasin) and at 0 at the bar, its record `soldout:<id>` is written with `stock: true`: the tablets, the QR menu
// and the website then refuse it, exactly as when the bar marks it by hand. It is deleted once some stock is back.
// Only drinks: a dish's recipe is made of ingredients whose stock is counted too roughly to stop its sale.
import { tx, type Client } from './db.js';
import { announce, onApplied, type Applied } from './applied.js';
import { currentShiftId } from './till.js';
import { onStockChange, recipeOf } from './stock.js';

type Row = { id: string; qty_mag: unknown; qty_bar: unknown };

/** the drinks on the menu that nothing is left of: id → name */
async function emptyDrinks(c: Client): Promise<Map<string, string>> {
  const carte = (await c.query(`SELECT value FROM entities WHERE key = 'carte'`)).rows[0]?.value || {};
  const barCats = new Set((carte.cats || []).filter((x: any) => x?.dest === 'bar').map((x: any) => x.id));
  // what the store sent and the bar has not received yet is in neither place, but it is not gone
  const way = new Map<string, number>();
  for (const r of (await c.query(`SELECT record FROM stock_transfers WHERE status = 'sent' AND record->>'to' = 'bar'`)).rows) {
    for (const l of r.record.lines || []) way.set(l.art, (way.get(l.art) || 0) + (Number(l.sent) || 0));
  }
  // each place counts from 0: a store at −12 (a count not made yet) does not hide the bottles at the bar
  const left = new Map<string, number>((await c.query('SELECT id, qty_mag, qty_bar FROM stock_articles WHERE active')).rows
    .map((a: Row) => [a.id, Math.max(0, Number(a.qty_mag)) + Math.max(0, Number(a.qty_bar)) + (way.get(a.id) || 0)]));
  const out = new Map<string, string>();
  for (const it of carte.items || []) {
    if (!it || !barCats.has(it.cat) || it.active === false || it.removed) continue;
    const sizes: string[] = (it.groups || []).filter((g: any) => g?.variant).flatMap((g: any) => (g.choices || []).map((x: any) => String(x[0])));
    // a drink sold in several sizes stays on sale while one of them can be served
    const recipes = sizes.length ? sizes.map(s => recipeOf(it, '', s)) : [recipeOf(it, '')];
    if (recipes.every(r => r.some(([art]) => left.has(art) && left.get(art)! <= 0))) out.set(String(it.id), String(it.name));
  }
  return out;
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
