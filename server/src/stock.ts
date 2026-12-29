// Stock: articles kept in three places (magasin, bar, cuisine). A quantity only ever changes through a movement:
// reception, sale, transfer, loss, count. Sales take each dish's recipe (fiche technique, set on the menu item in
// Carte & prix) out of the station that prepared it, once, when the line is marked ready or at the latest when paid.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser, type User } from './auth.js';
import { HttpError, has } from './rules/types.js';

export const LOCS = ['mag', 'bar', 'cui'] as const;
export type Loc = typeof LOCS[number];
export const LOC_NAME: Record<Loc, string> = { mag: 'Magasin', bar: 'Bar', cui: 'Cuisine' };
export const CATS = ['bieres', 'sucreries', 'spiritueux', 'bar_ing', 'viandes', 'epicerie', 'frais', 'energie', 'autres'];
export const UNITS = ['btl', 'brique', 'pièce', 'kg', 'L', 'botte', 'sac', 'bouteille'];
export const BUYS = ['casier', 'carton', 'pack', 'sac', 'bidon', 'régime'];
/** units that can be served by the glass and measured in cl */
export const GLASS_UNITS = ['btl', 'brique', 'bouteille'];
export const WHY = { in: ['reception', 'marche', 'retour'], out: ['casse', 'perime', 'repas', 'offert'] } as const;
const WHY_LABEL: Record<string, string> = { reception: 'Réception fournisseur', marche: 'Achat au marché', retour: 'Retour en stock', casse: 'Casse', perime: 'Périmé ou abîmé', repas: 'Repas du personnel', offert: 'Offert' };

export type Article = {
  id: string; name: string; cat: string; sup: string; unit: string;
  buy: { unit: string; n: number } | null; use: { unit: 'cl'; n: number } | null;
  cost: number; min: Record<Loc, number>; track: 'v' | 'i'; active: boolean; qty: Record<Loc, number>;
  /** deposit (consigne) on each crate or pack, F */
  dep?: { n: number } | null;
};

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const bad = (m: string): never => { throw new HttpError(400, m); };
const isLoc = (l: unknown): l is Loc => typeof l === 'string' && (LOCS as readonly string[]).includes(l);
const num = (x: unknown) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x.replace(',', '.')) : NaN);
const qtyOk = (n: number, min = 0) => Number.isFinite(n) && n >= min && n <= 1e7;

/** stock is used by the back-office and by the storekeeper's screen */
export const canSee = (u: User) => has(u, 'admin', 'stock');
/** losses and inventories change what the stock is worth: the back-office, or the storekeeper with « Ajuster le stock » */
export const canAdjust = (u: User) => has(u, 'admin') || (has(u, 'stock') && u.perms.includes('stockAdj'));

function rowToArt(r: any): Article {
  return { ...r.record, id: r.id, active: r.active, qty: { mag: Number(r.qty_mag), bar: Number(r.qty_bar), cui: Number(r.qty_cui) } };
}

/** locks articles one by one in the order sales use (JavaScript's sort, whatever the database collation),
 *  so two transactions never wait on each other */
export async function lockAll(c: Client, ids: string[]): Promise<void> {
  for (const id of [...new Set(ids.map(String))].sort()) await c.query('SELECT 1 FROM stock_articles WHERE id = $1 FOR UPDATE', [id]);
}

export async function lockArt(c: Client, id: string): Promise<Article | null> {
  const r = await c.query('SELECT * FROM stock_articles WHERE id = $1 FOR UPDATE', [id]);
  return r.rows[0] ? rowToArt(r.rows[0]) : null;
}

/** the only way a quantity changes */
export async function move(c: Client, a: Article, type: string, loc: Loc, qty: number, who: User | { id: string | null; short: string }, ref = ''): Promise<void> {
  const q = r3(qty);
  if (!q) return;
  await c.query(`UPDATE stock_articles SET qty_${loc} = qty_${loc} + $2 WHERE id = $1`, [a.id, q]);
  await c.query('INSERT INTO stock_moves(type, art, loc, qty, cost, who, staff_id, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
    [type, a.id, loc, q, Math.round(a.cost || 0), who.short, who.id, String(ref || '').slice(0, 160)]);
  a.qty[loc] = r3((a.qty[loc] || 0) + q);
}

async function log(c: Client, u: User, text: string): Promise<void> {
  const s = await c.query('SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1');
  await c.query('INSERT INTO activity_log(staff_id, who, kind, text, shift_id) VALUES ($1,$2,$3,$4,$5)', [u.id, u.short, 'stock', text.slice(0, 500), s.rows[0]?.id ?? null]);
}

// ---------- recipes and sales ----------
type Recipe = { base?: unknown; v?: Record<string, unknown> };
type Ing = [string, number];
const ings = (x: unknown): Ing[] => (Array.isArray(x) ? x : []).filter((e): e is Ing => Array.isArray(e) && typeof e[0] === 'string' && Number(e[1]) > 0).map(e => [e[0], Number(e[1])]);

/** what one sale of a menu item takes from stock: the recipe of the chosen size if it has one, otherwise the base recipe */
/** a label as the tablet writes it in a line's detail: parts joined with ' · ', each trimmed */
const tidy = (s: string) => String(s || '').split('·').map(x => x.trim()).filter(Boolean).join(' · ');

type MenuItem = { recipe?: Recipe | null; groups?: { variant?: boolean; choices?: [string, number][] }[] };
const parts = (s: string) => tidy(s).split(' · ').filter(Boolean);

/** whether `rest` (labels left in a detail once the size is taken out) and `extra` (price above the size)
 *  can come from the item's add-ons */
function addOnsFit(it: MenuItem, rest: string[], extra: number | undefined): boolean {
  const adds = (it.groups || []).filter(g => !g.variant).flatMap(g => g.choices || []);
  const words = new Set(adds.flatMap(c => parts(c[0])));
  if (!rest.every(w => words.has(w))) return false;
  if (extra === undefined) return true;
  let sums = new Set<number>([0]);
  for (const [, p] of adds) if (Number(p) && sums.size < 4096) sums = new Set([...sums, ...[...sums].map(x => x + Number(p))]);
  return sums.has(extra);
}

/**
 * The fiche technique of one sale. A line sent since the size is kept names it. Older lines only carry the
 * detail, which joins the chosen labels with ' · ' (and a label may itself hold ' · '): a size is taken when
 * its whole label is there and the rest of the detail and of the price can come from add-ons. When that
 * leaves more than one size, the sale is ambiguous and only the base recipe is taken; the count corrects it.
 */
export function recipeOf(item: MenuItem | undefined, detail: string, variant?: unknown, unit?: unknown): Ing[] {
  const r = item?.recipe;
  if (!item || !r || typeof r !== 'object') return [];
  const keys = r.v && typeof r.v === 'object' ? Object.keys(r.v).filter(k => tidy(k)) : [];
  if (typeof variant === 'string') {
    const k = keys.find(k => k === variant) ?? keys.find(k => tidy(k) === tidy(variant));
    if (k !== undefined) { const x = ings(r.v![k]); if (x.length) return x; }
    return ings(r.base);
  }
  const d = parts(detail);
  const sizes = (item.groups || []).find(g => g.variant)?.choices || [];
  // every size of the menu counts, with a recipe or not; without the menu's sizes (a recipe kept after the
  // size was renamed), the recipe labels alone decide
  const cands: [string, number | undefined][] = sizes.length ? sizes.map(c => [c[0], Number(c[1])]) : keys.map(k => [k, undefined]);
  const fits = cands.filter(([label, price]) => {
    const kp = parts(label);
    if (!kp.length) return false;
    for (let i = 0; i + kp.length <= d.length; i++) {
      if (!kp.every((w, j) => d[i + j] === w)) continue;
      const extra = typeof unit === 'number' && price !== undefined ? unit - price : undefined;
      if (!sizes.length || addOnsFit(item, d.slice(0, i).concat(d.slice(i + kp.length)), extra)) return true;
    }
    return false;
  });
  if (fits.length === 1) {
    const k = keys.find(k => tidy(k) === tidy(fits[0][0]));
    if (k !== undefined) { const x = ings(r.v![k]); if (x.length) return x; }
  }
  return ings(r.base);
}

type SoldLine = { uid?: unknown; id?: unknown; qty?: unknown; unit?: unknown; detail?: unknown; variant?: unknown; dest?: unknown; status?: unknown };

/**
 * Takes the recipes of these order lines out of the stock of the station that prepares them (bar or cuisine).
 * Each line is taken once, however often it is passed. Articles « compté à l'inventaire » are left to the count.
 * Returns whether any quantity changed.
 */
export async function deductLines(c: Client, lines: SoldLine[], who: User, ref: string): Promise<boolean> {
  const live = lines.filter(l => l && typeof l.uid === 'string' && l.uid && l.status !== 'draft' && l.status !== 'cancelled' && Number(l.qty) > 0);
  if (!live.length) return false;
  const any = await c.query('SELECT 1 FROM stock_articles WHERE active LIMIT 1');
  if (!any.rows[0]) return false;
  const fresh = await c.query('INSERT INTO stock_sold(line) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING RETURNING line', [live.map(l => String(l.uid))]);
  const take = new Set<string>(fresh.rows.map((r: any) => r.line));
  if (!take.size) return false;
  const carte = (await c.query(`SELECT value FROM entities WHERE key = 'carte'`)).rows[0]?.value || {};
  const items: any[] = carte.items || [];
  // one total per article and place, taken in a fixed order so two stations never wait on each other
  const need = new Map<string, number>();
  for (const l of live) {
    if (!take.has(String(l.uid))) continue;
    const loc: Loc = l.dest === 'bar' ? 'bar' : 'cui';
    for (const [aid, q] of recipeOf(items.find(i => i && i.id === l.id), String(l.detail || ''), l.variant, l.unit)) {
      const k = aid + '\u0000' + loc;
      need.set(k, (need.get(k) || 0) + q * Number(l.qty));
    }
  }
  let changed = false;
  for (const k of [...need.keys()].sort()) {
    const [aid, loc] = k.split('\u0000') as [string, Loc];
    const a = await lockArt(c, aid);
    if (!a || !a.active || a.track === 'i') continue;
    const n = r3((a.use ? need.get(k)! / a.use.n : need.get(k)!));
    if (!n) continue;
    await move(c, a, 'vente', loc, -n, who, ref);
    changed = true;
  }
  return changed;
}

let pending: ReturnType<typeof setTimeout> | undefined;
const watchers: (() => void)[] = [];
/** live.ts (the screens) and stockout.ts (drinks at 0) register here, kept out of this module's imports, which the order rules share */
export const onStockChange = (fn: () => void) => { watchers.push(fn); };
/** tells every screen that the stock changed, once committed; a burst of sales is sent as one message */
export function stockChanged(): void {
  clearTimeout(pending);
  pending = setTimeout(() => { for (const f of watchers) f(); }, 150);
}

// ---------- reading ----------
export async function stockState() {
  const arts = (await pool.query('SELECT * FROM stock_articles ORDER BY created_at, id')).rows.map(rowToArt);
  const trs = (await pool.query('SELECT record FROM stock_transfers ORDER BY at DESC LIMIT 40')).rows.map((r: any) => r.record);
  const counts = (await pool.query(`SELECT id, loc, extract(epoch from at)*1000 AS at, who, n, gaps, value FROM stock_counts ORDER BY at DESC LIMIT 30`)).rows.map((r: any) => ({ ...r, at: Number(r.at) }));
  return { arts, transfers: trs, counts };
}

const GROUPS: Record<string, string[]> = { vente: ['vente'], in: ['reception', 'marche', 'retour', 'ouverture'], tr: ['envoi', 'transfert', 'ecart'], loss: ['casse', 'perime', 'repas', 'offert'], inv: ['inventaire'] };

export async function stockMoves(q: { art?: string; loc?: string; group?: string; limit?: string | number }) {
  const where: string[] = [], args: unknown[] = [];
  if (q.art) { args.push(String(q.art)); where.push('art = $' + args.length); }
  if (isLoc(q.loc)) { args.push(q.loc); where.push('loc = $' + args.length); }
  if (q.group && GROUPS[q.group]) { args.push(GROUPS[q.group]); where.push('type = ANY($' + args.length + ')'); }
  const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));
  const r = await pool.query(`SELECT id, extract(epoch from at)*1000 AS at, type, art, loc, qty, cost, who, ref FROM stock_moves ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ${limit}`, args);
  return r.rows.map((m: any) => ({ id: String(m.id), at: Number(m.at), type: m.type, art: m.art, loc: m.loc, qty: Number(m.qty), cost: m.cost, by: m.who || '', ref: m.ref || '' }));
}

// ---------- writing ----------
function cleanArticle(b: any) {
  const name = String(b?.name || '').trim().replace(/\s+/g, ' ');
  if (!name) bad('Indiquez le nom de l’article.');
  if (name.length > 80) bad('Nom trop long.');
  const cat = CATS.includes(b.cat) ? b.cat : bad('Catégorie inconnue.');
  const unit = UNITS.includes(b.unit) ? b.unit : bad('Unité inconnue.');
  let buy: Article['buy'] = null;
  if (b.buy) {
    const n = num(b.buy.n);
    if (!BUYS.includes(b.buy.unit)) bad('Conditionnement inconnu.');
    if (!Number.isInteger(n) || n < 1 || n > 1000) bad('Indiquez combien d’unités contient un ' + b.buy.unit + '.');
    buy = { unit: b.buy.unit, n };
  }
  let use: Article['use'] = null;
  if (b.use) {
    const n = num(b.use.n);
    if (!GLASS_UNITS.includes(unit)) bad('Seules les bouteilles et les briques se servent au verre.');
    if (!qtyOk(n, 1) || n > 1000) bad('Indiquez la contenance en cl.');
    use = { unit: 'cl', n };
  }
  // the purchase cost is optional: left empty, it is saved as 0 (not known yet)
  const cost = b.cost == null || b.cost === '' ? 0 : Math.round(num(b.cost));
  if (!Number.isFinite(cost) || cost < 0 || cost > 1e8) bad('Coût d’achat invalide.');
  const min = {} as Record<Loc, number>;
  for (const l of LOCS) { const v = num(b.min?.[l] ?? 0); min[l] = Number.isFinite(v) && v >= 0 ? r3(v) : bad('Seuil minimum invalide.'); }
  const track = b.track === 'i' ? 'i' : 'v';
  const sup = String(b.sup || '').trim().slice(0, 60);
  // a crate or pack bought with a deposit (consigne): its amount per crate
  let dep: { n: number } | null = null;
  if (b.dep && buy) {
    const n = Math.round(num(b.dep.n));
    if (!Number.isFinite(n) || n <= 0 || n > 1e6) bad('Indiquez le montant de la consigne par ' + buy.unit + '.');
    dep = { n };
  }
  return { name, cat, sup, unit, buy, use, cost, min, track, dep };
}

const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 18);

async function saveArticle(c: Client, u: User, b: any) {
  const rec = cleanArticle(b);
  const dup = await c.query(`SELECT id FROM stock_articles WHERE active AND lower(record->>'name') = lower($1) AND id <> $2`, [rec.name, String(b.id || '')]);
  if (dup.rows[0]) bad('Un article porte déjà ce nom.');
  if (b.id) {
    const a = await lockArt(c, String(b.id));
    if (!a) throw new HttpError(404, 'Article introuvable');
    await c.query('UPDATE stock_articles SET record = $2, active = true WHERE id = $1', [a.id, rec]);
    await log(c, u, 'Article de stock modifié · ' + rec.name);
    return a.id;
  }
  const id = (slug(rec.name) || 'article') + '_' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 4);
  await c.query('INSERT INTO stock_articles(id, record) VALUES ($1,$2)', [id, rec]);
  const a = (await lockArt(c, id))!;
  for (const l of LOCS) {
    const q = num(b.init?.[l] ?? 0);
    if (!Number.isFinite(q) || q < 0) bad('Stock de départ invalide.');
    if (q > 0) await move(c, a, 'ouverture', l, q, u, 'Stock de départ');
  }
  await log(c, u, 'Article de stock créé · ' + rec.name);
  return id;
}

async function recordMove(c: Client, u: User, b: any) {
  const dir = b?.dir === 'in' ? 'in' : b?.dir === 'out' ? 'out' : bad('Choisissez entrée ou sortie.');
  if (dir === 'out' && !canAdjust(u)) throw new HttpError(403, 'Il faut le droit « Ajuster le stock » pour déclarer une sortie');
  const why = (WHY[dir] as readonly string[]).includes(b.why) ? String(b.why) : bad('Choisissez le motif.');
  const loc: Loc = isLoc(b.loc) ? b.loc : bad('Choisissez l’emplacement.');
  const q = num(b.qty);
  if (!qtyOk(q) || q <= 0) bad('Indiquez la quantité.');
  const a = await lockArt(c, String(b.art || ''));
  if (!a || !a.active) bad('Choisissez l’article.');
  const note = String(b.note || '').trim().slice(0, 120);
  await move(c, a!, why, loc, dir === 'out' ? -q : q, u, note || WHY_LABEL[why]);
  await log(c, u, WHY_LABEL[why] + ' · ' + r3(q) + ' ' + a!.unit + ' ' + a!.name + ' · ' + LOC_NAME[loc]);
}

async function lockTransfer(c: Client, id: string) {
  const r = await c.query('SELECT record FROM stock_transfers WHERE id = $1 FOR UPDATE', [id]);
  if (!r.rows[0]) throw new HttpError(404, 'Transfert introuvable');
  return r.rows[0].record;
}
const saveTransfer = (c: Client, t: any) => c.query('UPDATE stock_transfers SET status = $2, record = $3 WHERE id = $1', [t.id, t.status, t]);

async function createTransfer(c: Client, u: User, b: any, verb = 'préparé') {
  const to: Loc = b?.to === 'bar' || b?.to === 'cui' ? b.to : bad('Choisissez la destination.');
  const lines: { art: string; ask: number }[] = [];
  const raw = Array.isArray(b.lines) ? b.lines.slice(0, 80) : [];
  await lockAll(c, raw.map((l: any) => String(l?.art || '')));
  for (const l of raw) {
    const q = num(l?.qty ?? l?.ask);
    if (!qtyOk(q) || q <= 0) bad('Quantité invalide.');
    const a = await lockArt(c, String(l.art || ''));
    if (!a || !a.active) bad('Article introuvable.');
    if (lines.some(x => x.art === a!.id)) bad('Article en double : ' + a!.name);
    lines.push({ art: a!.id, ask: r3(q) });
  }
  if (!lines.length) bad('Ajoutez au moins un article.');
  const n = Number((await c.query(`SELECT nextval('stock_tr_seq') AS n`)).rows[0].n);
  const id = 'TR-' + String(n).padStart(3, '0');
  const t = { id, status: 'requested', at: Date.now(), by: u.short, to, lines };
  await c.query('INSERT INTO stock_transfers(id, status, record) VALUES ($1,$2,$3)', [id, t.status, t]);
  await log(c, u, 'Transfert ' + verb + ' · ' + id + ' · magasin → ' + LOC_NAME[to as Loc].toLowerCase());
  return id;
}

async function sendTransfer(c: Client, u: User, id: string, b: any) {
  const t = await lockTransfer(c, id);
  if (t.status !== 'requested') throw new HttpError(409, 'Ce transfert a déjà été envoyé');
  const sent = b?.sent && typeof b.sent === 'object' ? b.sent : {};
  await lockAll(c, t.lines.map((l: any) => l.art));
  for (const l of t.lines) {
    const a = await lockArt(c, l.art);
    const q = l.art in sent ? num(sent[l.art]) : l.ask;
    if (!qtyOk(q)) bad('Quantité envoyée invalide.');
    l.sent = r3(q);
    if (a && l.sent) await move(c, a, 'envoi', 'mag', -l.sent, u, t.id);
  }
  Object.assign(t, { status: 'sent', sentBy: u.short, sentAt: Date.now() });
  await saveTransfer(c, t);
  await log(c, u, 'Transfert envoyé · ' + t.id + ' · magasin → ' + LOC_NAME[t.to as Loc].toLowerCase());
}

async function receiveTransfer(c: Client, u: User, id: string, b: any) {
  const t = await lockTransfer(c, id);
  if (t.status !== 'sent') throw new HttpError(409, t.status === 'received' ? 'Ce transfert a déjà été reçu' : 'Ce transfert n’a pas encore été envoyé');
  const recv = b?.recv && typeof b.recv === 'object' ? b.recv : {};
  await lockAll(c, t.lines.map((l: any) => l.art));
  let gaps = 0;
  for (const l of t.lines) {
    const a = await lockArt(c, l.art);
    const q = l.art in recv ? num(recv[l.art]) : l.sent || 0;
    if (!qtyOk(q) || q > (l.sent || 0) + 1e-9) bad('Quantité reçue invalide : pas plus que la quantité envoyée.');
    l.recv = r3(q);
    if (!a || !l.sent) continue;
    await move(c, a, 'transfert', t.to, l.sent, u, t.id);
    if (l.recv < l.sent) { gaps += 1; await move(c, a, 'ecart', t.to, -(l.sent - l.recv), u, t.id + ' · ' + l.recv + ' reçu(s) sur ' + l.sent); }
  }
  Object.assign(t, { status: 'received', recvBy: u.short, recvAt: Date.now() });
  await saveTransfer(c, t);
  await log(c, u, 'Transfert reçu · ' + t.id + (gaps ? ' · ' + gaps + ' écart(s)' : ''));
  return gaps;
}

async function cancelTransfer(c: Client, u: User, id: string) {
  const t = await lockTransfer(c, id);
  if (t.status !== 'requested') throw new HttpError(409, 'Un transfert envoyé ne s’annule plus : la cuisine ou le bar confirme ce qu’il a reçu');
  await c.query('DELETE FROM stock_transfers WHERE id = $1', [id]);
  await log(c, u, 'Transfert annulé · ' + id);
}

async function validateCount(c: Client, u: User, b: any) {
  if (!canAdjust(u)) throw new HttpError(403, 'Il faut le droit « Ajuster le stock » pour valider un inventaire');
  const loc: Loc = isLoc(b?.loc) ? b.loc : bad('Choisissez l’emplacement.');
  const counted = b.counted && typeof b.counted === 'object' ? b.counted : {};
  const ids = Object.keys(counted).sort();
  if (!ids.length) bad('Comptez au moins un article.');
  const n = Number((await c.query(`SELECT nextval('stock_inv_seq') AS n`)).rows[0].n);
  const id = 'INV-' + n;
  let gaps = 0, value = 0;
  for (const aid of ids) {
    const q = num(counted[aid]);
    if (!qtyOk(q)) bad('Quantité comptée invalide.');
    const a = await lockArt(c, aid);
    if (!a) bad('Article introuvable.');
    const g = r3(q - (a!.qty[loc] || 0));
    if (Math.abs(g) < 1e-6) continue;
    gaps += 1; value += g * a!.cost;
    await move(c, a!, 'inventaire', loc, g, u, id);
  }
  await c.query('INSERT INTO stock_counts(id, loc, who, n, gaps, value) VALUES ($1,$2,$3,$4,$5,$6)', [id, loc, u.short, ids.length, gaps, Math.round(value)]);
  await log(c, u, 'Inventaire ' + LOC_NAME[loc as Loc].toLowerCase() + ' validé · ' + id + ' · ' + gaps + ' écart(s) · ' + Math.round(value) + ' F');
  return { id, gaps, value: Math.round(value) };
}

// ---------- kitchen and bar screens ----------
/** the place a kitchen or bar screen reads: its own, if the account works there (or sees the whole stock) */
function stationLoc(u: User, raw: unknown): 'bar' | 'cui' | null {
  const loc = raw === 'bar' ? 'bar' : raw === 'cui' ? 'cui' : null;
  if (!loc) return null;
  // the till runs the bar too (its « Bar » view): it sees and asks for the bar's stock
  return canSee(u) || (loc === 'bar' ? has(u, 'bar', 'caisse') : has(u, 'cuisine')) ? loc : null;
}
const isLowAt = (a: Article, loc: Loc) => a.active && (a.min[loc] || 0) > 0 && (a.qty[loc] || 0) < a.min[loc];
/** what the station asks for: enough to reach twice its minimum, by whole crates for what comes in crates */
export function askFor(a: Article, loc: Loc): number {
  const n = Math.max(1, a.min[loc] * 2 - (a.qty[loc] || 0));
  return a.buy && a.buy.unit === 'casier' && a.buy.n > 0 ? Math.ceil(n / a.buy.n) * a.buy.n : Math.ceil(n);
}

/** the station's own stock (for the low-stock bar and the quantity under each ticket line) and its pending transfers */
export async function stationStock(loc: 'bar' | 'cui') {
  const arts = (await pool.query('SELECT * FROM stock_articles WHERE active ORDER BY created_at, id')).rows.map(rowToArt)
    .map(a => ({ id: a.id, name: a.name, unit: a.unit, buy: a.buy, use: a.use, min: a.min[loc] || 0, qty: a.qty[loc] || 0 }));
  const trs = (await pool.query(`SELECT record FROM stock_transfers WHERE status IN ('requested', 'sent') AND record->>'to' = $1 ORDER BY at DESC`, [loc])).rows.map((r: any) => r.record);
  return { loc, arts, transfers: trs };
}

/** « Demander un transfert du magasin »: one request per station at a time, for every article under its minimum */
async function requestTransfer(c: Client, u: User, loc: 'bar' | 'cui') {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['stock:ask:' + loc]);
  const open = await c.query(`SELECT id FROM stock_transfers WHERE status = 'requested' AND record->>'to' = $1 LIMIT 1`, [loc]);
  if (open.rows[0]) return { id: open.rows[0].id as string, already: true, n: 0 };
  const low = (await c.query('SELECT * FROM stock_articles WHERE active ORDER BY created_at, id')).rows.map(rowToArt).filter(a => isLowAt(a, loc));
  if (!low.length) throw new HttpError(400, 'Aucun article sous le seuil : rien à demander.');
  const id = await createTransfer(c, u, { to: loc, lines: low.map(a => ({ art: a.id, ask: askFor(a, loc) })) }, 'demandé');
  return { id, already: false, n: low.length };
}

// ---------- routes ----------
type Handler = (c: Client, u: User, req: FastifyRequest) => Promise<unknown>;

export function stockRoutes(app: FastifyInstance): void {
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (!canSee(req.user!)) reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
  };
  // a write checks its request id before the stock access, so that any answer but « signed out » says what
  // became of a write sent before: done (its first answer), or refused and never recorded
  const write = (url: string, fn: Handler) => app.post(url, { preHandler: requireUser }, async (req, reply) => {
    // a retry after a lost answer carries the same request id: it gets the first answer and changes nothing
    const rid = String((req.headers['x-request-id'] as string) || '').slice(0, 80);
    try {
      let again = false;
      const resp = await tx(async c => {
        if (rid) {
          await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['stock:' + rid]);
          const prev = await c.query('SELECT response FROM applied_changesets WHERE id = $1', ['stock:' + rid]);
          if (prev.rows[0]) { again = true; return prev.rows[0].response; }
        }
        if (!canSee(req.user!)) throw new HttpError(403, 'Action non autorisée pour ce compte');
        const out = await fn(c, req.user!, req);
        const r = { ok: true, ...(out && typeof out === 'object' ? out : {}) };
        if (rid) await c.query('INSERT INTO applied_changesets(id, response) VALUES ($1,$2)', ['stock:' + rid, JSON.stringify(r)]);
        return r;
      });
      if (!again) stockChanged();
      return resp;
    } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra });
      throw e;
    }
  });
  const p = (req: FastifyRequest) => req.params as Record<string, string>;

  app.get('/api/stock', { preHandler: guard }, async () => stockState());
  app.get('/api/stock/station', { preHandler: requireUser }, async (req, reply) => {
    const loc = stationLoc(req.user!, (req.query as any)?.loc);
    if (!loc) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    return stationStock(loc);
  });
  app.post('/api/stock/station/request', { preHandler: requireUser }, async (req, reply) => {
    const loc = stationLoc(req.user!, (req.body as any)?.loc);
    if (!loc) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    try {
      const r = await tx(c => requestTransfer(c, req.user!, loc));
      if (!r.already) stockChanged();
      return { ok: true, ...r };
    } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra });
      throw e;
    }
  });
  app.get('/api/stock/moves', { preHandler: guard }, async req => ({ moves: await stockMoves(req.query as any) }));
  write('/api/stock/articles', async (c, u, req) => ({ id: await saveArticle(c, u, req.body) }));
  write('/api/stock/articles/:id/archive', async (c, u, req) => {
    const a = await lockArt(c, p(req).id);
    if (!a) throw new HttpError(404, 'Article introuvable');
    await c.query('UPDATE stock_articles SET active = false WHERE id = $1', [a.id]);
    await log(c, u, 'Article retiré du stock · ' + a.name);
  });
  write('/api/stock/moves', (c, u, req) => recordMove(c, u, req.body));
  write('/api/stock/transfers', async (c, u, req) => ({ id: await createTransfer(c, u, req.body) }));
  write('/api/stock/transfers/:id/send', (c, u, req) => sendTransfer(c, u, p(req).id, req.body));
  write('/api/stock/transfers/:id/receive', async (c, u, req) => ({ gaps: await receiveTransfer(c, u, p(req).id, req.body) }));
  write('/api/stock/transfers/:id/cancel', (c, u, req) => cancelTransfer(c, u, p(req).id));
  write('/api/stock/counts', (c, u, req) => validateCount(c, u, req.body));
}
