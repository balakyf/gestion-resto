// Suppliers: purchase orders (bons de commande), reception into the store with the quantities checked, what each
// supplier is owed with due dates, payments, and crates and bottles on deposit (consignes).
import type { FastifyInstance } from 'fastify';
import { pool, type Client } from './db.js';
import type { User } from './auth.js';
import { HttpError, has } from './rules/types.js';
import { canSee, lockAll, lockArt, move, type Article } from './stock.js';
import { EXPENSE_WARNING, addDays, addExpense, bad, isDay, logLine, num, readRoute, serviceDay, str, writeRoute } from './rest.js';

const admin = (u: User) => has(u, 'admin');
const r3 = (n: number) => Math.round(n * 1000) / 1000;
/** unit prices keep 4 decimals, so a pack price divided by its bottles invoices back to the same pack price */
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const ms = (col: string) => `(extract(epoch from ${col})*1000)::bigint`;
export const METHODS: Record<string, string> = { especes: 'Espèces', banque: 'Banque', momo: 'Mobile money' };

export type Supplier = { id: string; name: string; what: string; tel: string; days: number; note: string; active: boolean };
/** `amt`: what the receipts of this line were invoiced, each at the price of its day */
type PoLine = { art: string; name: string; unit: string; qty: number; cost: number; recv: number; amt?: number };
type Po = { id: string; sup: string; status: 'sent' | 'partial' | 'received' | 'cancelled'; at: number; by: string; note: string; expected: string; lines: PoLine[]; receptions: { at: number; by: string; amount: number }[]; closed?: boolean };

const rowToSup = (r: any): Supplier => ({ ...r.record, id: r.id, active: r.active });

async function lockSup(c: Client, id: string): Promise<Supplier> {
  const r = await c.query('SELECT * FROM suppliers WHERE id = $1 FOR UPDATE', [String(id || '')]);
  if (!r.rows[0]) throw new HttpError(404, 'Fournisseur introuvable');
  return rowToSup(r.rows[0]);
}
async function lockPo(c: Client, id: string): Promise<Po> {
  const r = await c.query('SELECT record FROM purchase_orders WHERE id = $1 FOR UPDATE', [String(id || '')]);
  if (!r.rows[0]) throw new HttpError(404, 'Bon de commande introuvable');
  return r.rows[0].record;
}
const savePo = (c: Client, po: Po) => c.query('UPDATE purchase_orders SET status = $2, record = $3 WHERE id = $1', [po.id, po.status, po]);

// ---------- balances ----------
type Entry = { id: string; at: number; kind: string; amount: number; po: string | null; due: string | null; method: string | null; note: string; who: string };

/**
 * What is still owed on each invoice: payments and credits settle the oldest first.
 * Returns the balance, the overdue part, the next due date and what is left on each order.
 */
export function settle(entries: Entry[], today: string) {
  const open = entries.filter(e => e.amount > 0).map(e => ({ ...e, left: e.amount }));
  let credit = -entries.filter(e => e.amount < 0).reduce((t, e) => t + e.amount, 0);
  for (const e of open) { const x = Math.min(credit, e.left); e.left -= x; credit -= x; }
  const balance = entries.reduce((t, e) => t + e.amount, 0);
  const left = open.filter(e => e.left > 0);
  const byPo: Record<string, number> = {};
  for (const e of open) if (e.po) byPo[e.po] = (byPo[e.po] || 0) + e.left;
  const dues = left.map(e => e.due || today).sort();
  return { balance, overdue: left.filter(e => (e.due || today) < today).reduce((t, e) => t + e.left, 0), nextDue: dues[0] || null, byPo };
}

async function entriesOf(c: Client | typeof pool, sup?: string): Promise<(Entry & { sup: string })[]> {
  const r = await c.query(`SELECT id, sup, ${ms('at')} AS at, kind, amount, po, to_char(due, 'YYYY-MM-DD') AS due, method, note, who FROM supplier_ledger ${sup ? 'WHERE sup = $1' : ''} ORDER BY id`, sup ? [sup] : []);
  return r.rows.map((x: any) => ({ id: String(x.id), sup: x.sup, at: Number(x.at), kind: x.kind, amount: x.amount, po: x.po, due: x.due, method: x.method, note: x.note || '', who: x.who || '' }));
}

async function crates(c: Client | typeof pool) {
  const r = await c.query(`SELECT d.sup, d.art, SUM(d.n)::int AS n, SUM(d.amount)::int AS value, a.record AS art_rec FROM deposit_moves d JOIN stock_articles a ON a.id = d.art
    WHERE d.kind IN ('recu', 'rendu', 'ouverture') GROUP BY d.sup, d.art, a.record HAVING SUM(d.n) <> 0`);
  // valued at what was charged for them, whatever the article's deposit is today
  return r.rows.map((x: any) => ({ sup: x.sup, art: x.art, name: x.art_rec.name, buy: x.art_rec.buy?.unit || 'casier', n: x.n, dep: x.n ? Math.round(x.value / x.n) : 0, value: x.value }));
}

/** what a stock-only account may see of the suppliers: who they are and the orders, not what is owed */
const DEBT = ['balance', 'overdue', 'nextDue', 'cratesValue'] as const;
async function overview(u: User) {
  const today = await serviceDay();
  const sups = (await pool.query('SELECT * FROM suppliers ORDER BY record->>\'name\'')).rows.map(rowToSup);
  const all = await entriesOf(pool);
  const cr = await crates(pool);
  const byPo: Record<string, number> = {};
  const list = sups.map(s => {
    const st = settle(all.filter(e => e.sup === s.id), today);
    Object.assign(byPo, st.byPo);
    const mine = cr.filter(x => x.sup === s.id);
    const row: Record<string, unknown> = { ...s, balance: st.balance, overdue: st.overdue, nextDue: st.nextDue, crates: mine.reduce((t, x) => t + x.n, 0), cratesValue: mine.reduce((t, x) => t + x.value, 0) };
    if (!admin(u)) for (const k of DEBT) delete row[k];
    return row;
  });
  const pos = (await pool.query('SELECT record FROM purchase_orders ORDER BY at DESC LIMIT 150')).rows.map((r: any) => {
    const po: Po = r.record;
    const owed = po.receptions.reduce((t, x) => t + x.amount, 0);
    const amount = po.lines.reduce((t, l) => t + (po.status === 'sent' ? Math.round(l.cost * l.qty) : l.amt ?? Math.round(l.cost * l.recv)), 0);
    return admin(u) ? { ...po, amount, owed, left: byPo[po.id] ?? 0, paid: owed > 0 && (byPo[po.id] ?? 0) <= 0 } : { ...po, amount };
  });
  return { today, suppliers: list, pos, debts: admin(u) };
}

async function ledger(id: string) {
  const s = await pool.query('SELECT * FROM suppliers WHERE id = $1', [id]);
  if (!s.rows[0]) throw new HttpError(404, 'Fournisseur introuvable');
  let run = 0;
  const entries = (await entriesOf(pool, id)).map(e => ({ ...e, run: (run += e.amount) }));
  return { supplier: rowToSup(s.rows[0]), entries: entries.reverse().slice(0, 300) };
}

// ---------- suppliers ----------
const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 16);

async function saveSupplier(c: Client, u: User, b: any) {
  const name = str(b?.name, 80) || bad('Indiquez le nom du fournisseur.');
  const days = Math.round(num(b.days ?? 0));
  if (!Number.isFinite(days) || days < 0 || days > 365) bad('Délai de paiement : de 0 à 365 jours.');
  const rec = { name, what: str(b.what, 120), tel: str(b.tel, 40), days, note: str(b.note, 300) };
  const dup = await c.query(`SELECT 1 FROM suppliers WHERE active AND lower(record->>'name') = lower($1) AND id <> $2`, [name, String(b.id || '')]);
  if (dup.rows[0]) bad('Un fournisseur porte déjà ce nom.');
  if (b.id) {
    const s = await lockSup(c, b.id);
    await c.query('UPDATE suppliers SET record = $2, active = true WHERE id = $1', [s.id, rec]);
    await logLine(c, u, 'supplier', 'Fournisseur modifié · ' + name);
    return { id: s.id };
  }
  const id = (slug(name) || 'fournisseur') + '_' + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 4);
  await c.query('INSERT INTO suppliers(id, record) VALUES ($1,$2)', [id, rec]);
  await logLine(c, u, 'supplier', 'Fournisseur créé · ' + name);
  return { id };
}

async function archiveSupplier(c: Client, u: User, id: string) {
  const s = await lockSup(c, id);
  const open = await c.query(`SELECT 1 FROM purchase_orders WHERE sup = $1 AND status IN ('sent','partial') LIMIT 1`, [s.id]);
  if (open.rows[0]) bad('Ce fournisseur a des commandes en cours : réceptionnez-les ou annulez-les d’abord.');
  await c.query('UPDATE suppliers SET active = false WHERE id = $1', [s.id]);
  await logLine(c, u, 'supplier', 'Fournisseur retiré · ' + s.name);
}

// ---------- purchase orders ----------
async function createPo(c: Client, u: User, b: any) {
  const s = await lockSup(c, b?.sup);
  if (!s.active) bad('Ce fournisseur a été retiré.');
  const raw: any[] = Array.isArray(b.lines) ? b.lines : [];
  const lines: PoLine[] = [];
  for (const l of raw) {
    const qty = r3(num(l?.qty)), cost = r4(num(l?.cost));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) bad('Quantité commandée invalide.');
    if (!Number.isFinite(cost) || cost < 0 || cost > 1e8) bad('Prix d’achat invalide.');
    const a = (await c.query('SELECT id, record FROM stock_articles WHERE id = $1 AND active', [String(l.art || '')])).rows[0];
    if (!a) bad('Article introuvable.');
    if (lines.some(x => x.art === a.id)) bad('Un article apparaît deux fois : regroupez les quantités.');
    lines.push({ art: a.id, name: a.record.name, unit: a.record.unit, qty, cost, recv: 0 });
  }
  if (!lines.length) bad('Ajoutez au moins un article.');
  if (b.expected && !isDay(b.expected)) bad('Date de livraison invalide.');
  const n = Number((await c.query(`SELECT nextval('po_seq') AS n`)).rows[0].n);
  const id = 'BC-' + String(n).padStart(4, '0');
  const po: Po = { id, sup: s.id, status: 'sent', at: Date.now(), by: u.short, note: str(b.note, 300), expected: b.expected || '', lines, receptions: [] };
  await c.query('INSERT INTO purchase_orders(id, sup, status, record) VALUES ($1,$2,$3,$4)', [id, s.id, po.status, po]);
  const total = lines.reduce((t, l) => t + l.qty * l.cost, 0);
  await logLine(c, u, 'supplier', 'Bon de commande ' + id + ' · ' + s.name + ' · ' + Math.round(total) + ' F');
  return { id };
}

/** crates (or packs) a quantity of bottles fills */
const packsOf = (a: Article, q: number) => (a.buy && a.buy.n > 0 ? Math.round(q / a.buy.n) : 0);
/** crates a receipt brings, counted on the order's running total so splitting a delivery changes nothing */
export const packsBetween = (a: Article, before: number, after: number) => packsOf(a, after) - packsOf(a, before);

/** what returning n of the crates still owed credits: their share of what was charged for them */
async function returnValue(c: Client, sup: string, art: string, n: number): Promise<number> {
  const r = await c.query(`SELECT COALESCE(SUM(n),0)::int AS n, COALESCE(SUM(amount),0)::int AS v FROM deposit_moves WHERE sup = $1 AND art = $2 AND kind IN ('recu','rendu','ouverture')`, [sup, art]);
  const { n: out, v } = r.rows[0];
  return out > 0 ? Math.round(v * Math.min(n, out) / out) : 0;
}

async function outstanding(c: Client, sup: string, art: string): Promise<number> {
  const r = await c.query(`SELECT COALESCE(SUM(n),0)::int AS n FROM deposit_moves WHERE sup = $1 AND art = $2 AND kind IN ('recu','rendu','ouverture')`, [sup, art]);
  return r.rows[0].n;
}

async function receivePo(c: Client, u: User, id: string, b: any) {
  const po = await lockPo(c, id);
  if (po.status !== 'sent' && po.status !== 'partial') throw new HttpError(409, po.status === 'cancelled' ? 'Ce bon de commande est annulé' : 'Ce bon de commande est déjà réceptionné');
  const s = await lockSup(c, po.sup);
  const recv = b?.lines && typeof b.lines === 'object' ? b.lines : {};
  const costs = b?.cost && typeof b.cost === 'object' ? b.cost : {};
  const empties = b?.empties && typeof b.empties === 'object' ? b.empties : {};
  const day = await serviceDay(c);
  await lockAll(c, po.lines.map(l => l.art));
  let amount = 0, deposit = 0, got = 0;
  const ref = po.id + ' · ' + s.name;
  for (const l of po.lines) {
    const before = l.recv;
    const q = l.art in recv ? r3(num(recv[l.art])) : r3(Math.max(0, l.qty - l.recv));
    if (!Number.isFinite(q) || q < 0 || q > 1e6) bad('Quantité reçue invalide.');
    if (l.art in costs) {
      const k = r4(num(costs[l.art]));
      if (!Number.isFinite(k) || k < 0 || k > 1e8) bad('Prix d’achat invalide.');
      l.cost = k;
    }
    const a = await lockArt(c, l.art);
    const e = Math.round(num(empties[l.art] ?? 0));
    if (!Number.isFinite(e) || e < 0) bad('Nombre de vides rendus invalide.');
    if (!q && !e) continue;
    if (!a) bad('Article introuvable : ' + l.name);
    if (q) {
      // the average cost follows what the stock is worth (an unknown cost of 0 is replaced by the price paid)
      const held = Math.max(0, a!.qty.mag + a!.qty.bar + a!.qty.cui);
      const avg = Math.round(held > 0 && a!.cost > 0 ? (held * a!.cost + q * l.cost) / (held + q) : l.cost);
      // the movement is valued at the price paid
      await move(c, { ...a!, cost: l.cost }, 'reception', 'mag', q, u, ref);
      if (avg !== a!.cost) { await c.query(`UPDATE stock_articles SET record = jsonb_set(record, '{cost}', to_jsonb($2::int)) WHERE id = $1`, [a!.id, avg]); a!.cost = avg; }
      l.recv = r3(l.recv + q);
      const x = Math.round(q * l.cost);
      l.amt = (l.amt ?? Math.round(before * l.cost)) + x;
      amount += x; got += 1;
    }
    const unit = a!.buy?.unit || 'casier';
    const full = a!.dep && a!.buy ? packsBetween(a!, before, l.recv) : 0;
    if (full) {
      await c.query(`INSERT INTO deposit_moves(kind, sup, art, n, amount, ref, who, staff_id) VALUES ('recu',$1,$2,$3,$4,$5,$6,$7)`, [s.id, a!.id, full, full * a!.dep!.n, po.id, u.short, u.id]);
      deposit += full * a!.dep!.n;
    }
    if (e) {
      // empties can go back as long as crates are owed, even if the article no longer carries a deposit
      const out = await outstanding(c, s.id, a!.id);
      if (!out) bad(a!.name + ' n’a pas de consigne due.');
      if (e > out) bad('Plus de ' + unit + 's vides rendus que de ' + unit + 's dus pour ' + a!.name + '.');
      const v = await returnValue(c, s.id, a!.id, e);
      await c.query(`INSERT INTO deposit_moves(kind, sup, art, n, amount, ref, who, staff_id) VALUES ('rendu',$1,$2,$3,$4,$5,$6,$7)`, [s.id, a!.id, -e, -v, po.id, u.short, u.id]);
      deposit -= v;
    }
  }
  if (!got && !deposit) bad('Indiquez au moins une quantité reçue.');
  const due = addDays(day, s.days || 0);
  if (amount) await c.query(`INSERT INTO supplier_ledger(sup, kind, amount, po, due, note, who, staff_id) VALUES ($1,'facture',$2,$3,$4,$5,$6,$7)`, [s.id, amount, po.id, due, 'Réception ' + po.id, u.short, u.id]);
  if (deposit) await c.query(`INSERT INTO supplier_ledger(sup, kind, amount, po, due, note, who, staff_id) VALUES ($1,'consigne',$2,$3,$4,$5,$6,$7)`, [s.id, deposit, po.id, due, deposit > 0 ? 'Consignes ' + po.id : 'Vides rendus ' + po.id, u.short, u.id]);
  po.receptions.push({ at: Date.now(), by: u.short, amount: amount + deposit });
  po.status = po.lines.every(l => l.recv >= l.qty - 1e-6) ? 'received' : 'partial';
  await savePo(c, po);
  await logLine(c, u, 'supplier', 'Réception ' + po.id + ' · ' + s.name + ' · ' + amount + ' F' + (deposit ? ' · consignes ' + deposit + ' F' : ''));
  return { status: po.status, amount, deposit, due };
}

async function cancelPo(c: Client, u: User, id: string) {
  const po = await lockPo(c, id);
  if (po.status !== 'sent') throw new HttpError(409, po.status === 'partial' ? 'Une partie est déjà reçue : clôturez le bon plutôt que l’annuler' : 'Ce bon de commande ne s’annule plus');
  po.status = 'cancelled';
  await savePo(c, po);
  await logLine(c, u, 'supplier', 'Bon de commande annulé · ' + po.id);
}

async function closePo(c: Client, u: User, id: string) {
  const po = await lockPo(c, id);
  if (po.status !== 'partial') throw new HttpError(409, 'Seul un bon reçu en partie se clôture');
  po.status = 'received'; po.closed = true;
  await savePo(c, po);
  await logLine(c, u, 'supplier', 'Bon de commande clôturé sans le reste · ' + po.id);
}

// ---------- payments ----------
async function pay(c: Client, u: User, id: string, b: any) {
  const s = await lockSup(c, id);
  const amount = Math.round(num(b?.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) bad('Indiquez le montant payé.');
  const method = METHODS[b.method] ? String(b.method) : bad('Choisissez le moyen de paiement.');
  const bal = (await c.query('SELECT COALESCE(SUM(amount),0)::int AS b FROM supplier_ledger WHERE sup = $1', [s.id])).rows[0].b;
  if (amount > bal) bad(bal > 0 ? 'Le solde dû à ' + s.name + ' est de ' + bal + ' F : pas plus.' : 'Rien n’est dû à ' + s.name + '.');
  const note = str(b.note, 200);
  const r = await c.query(`INSERT INTO supplier_ledger(sup, kind, amount, method, note, who, staff_id) VALUES ($1,'paiement',$2,$3,$4,$5,$6) RETURNING id`, [s.id, -amount, method, note, u.short, u.id]);
  const lid = String(r.rows[0].id);
  const booked = await addExpense(c, u, { id: 'fpay-' + lid, day: await serviceDay(c), cat: 'fournisseurs', label: s.name + (note ? ' · ' + note : '') + ' · ' + METHODS[method], amount, src: method === 'especes' ? 'caisse' : 'banque', ref: 'supplier-pay:' + lid });
  await logLine(c, u, 'supplier', 'Paiement fournisseur · ' + s.name + ' · ' + amount + ' F · ' + METHODS[method]);
  return { id: lid, balance: bal - amount, ...(booked ? {} : { warning: EXPENSE_WARNING }) };
}

// ---------- deposits (consignes) ----------
async function deposits() {
  const cl = await pool.query(`SELECT id, ${ms('at')} AS at, cust, ref, n, amount, who FROM deposit_moves WHERE kind = 'client' AND NOT closed ORDER BY at DESC`);
  return { crates: await crates(pool), clients: cl.rows.map((x: any) => ({ id: String(x.id), at: Number(x.at), cust: x.cust || '', what: x.ref || '', n: x.n, amount: x.amount, who: x.who || '' })) };
}

async function depositMove(c: Client, u: User, b: any) {
  const kind = String(b?.kind || '');
  if (kind === 'rendu' || kind === 'ouverture') {
    const s = await lockSup(c, b.sup);
    const a = await lockArt(c, String(b.art || ''));
    if (!a) bad('Choisissez un article consigné.');
    // crates still owed can go back after the article's deposit was removed; new opening crates need a deposit
    if (kind === 'ouverture' && (!a!.dep || !a!.buy)) bad('Choisissez un article consigné.');
    const unit = a!.buy?.unit || 'casier';
    const n = Math.round(num(b.n));
    if (!Number.isInteger(n) || n <= 0 || n > 100000) bad('Indiquez le nombre de ' + unit + 's.');
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['dep:' + s.id + ':' + a!.id]);
    if (kind === 'rendu') {
      const out = await outstanding(c, s.id, a!.id);
      if (!out) bad('Aucun ' + unit + ' de ' + a!.name + ' n’est dû à ' + s.name + '.');
      if (n > out) bad('Seulement ' + out + ' ' + unit + '(s) de ' + a!.name + ' dus à ' + s.name + '.');
      // credited at what was charged for them, not at today's deposit
      const v = await returnValue(c, s.id, a!.id, n);
      await c.query(`INSERT INTO deposit_moves(kind, sup, art, n, amount, ref, who, staff_id) VALUES ('rendu',$1,$2,$3,$4,$5,$6,$7)`, [s.id, a!.id, -n, -v, str(b.note, 120), u.short, u.id]);
      await c.query(`INSERT INTO supplier_ledger(sup, kind, amount, note, who, staff_id) VALUES ($1,'retour',$2,$3,$4,$5)`, [s.id, -v, n + ' ' + unit + '(s) vide(s) rendu(s) · ' + a!.name, u.short, u.id]);
      await logLine(c, u, 'supplier', 'Vides rendus · ' + s.name + ' · ' + n + ' × ' + a!.name);
    } else {
      // crates already here when the app started: owed back, their deposit was paid before (kept at today's
      // deposit, so returning them credits that)
      await c.query(`INSERT INTO deposit_moves(kind, sup, art, n, amount, ref, who, staff_id) VALUES ('ouverture',$1,$2,$3,$4,$5,$6,$7)`, [s.id, a!.id, n, n * a!.dep!.n, 'Stock de départ', u.short, u.id]);
      await logLine(c, u, 'supplier', 'Consignes de départ · ' + s.name + ' · ' + n + ' × ' + a!.name);
    }
    return;
  }
  if (kind === 'client') {
    const cust = str(b.cust, 80) || bad('Indiquez le nom du client.');
    const what = str(b.what, 80) || bad('Indiquez ce qui est consigné (bouteilles, casier…).');
    const n = Math.round(num(b.n)), amount = Math.round(num(b.amount));
    if (!Number.isInteger(n) || n <= 0 || n > 10000) bad('Indiquez le nombre.');
    if (!Number.isFinite(amount) || amount < 0 || amount > 1e7) bad('Montant de la consigne invalide.');
    const r = await c.query(`INSERT INTO deposit_moves(kind, n, amount, cust, ref, who, staff_id) VALUES ('client',$1,$2,$3,$4,$5,$6) RETURNING id`, [n, amount, cust, what, u.short, u.id]);
    await logLine(c, u, 'supplier', 'Consigne client · ' + cust + ' · ' + n + ' ' + what + ' · ' + amount + ' F');
    return { id: String(r.rows[0].id) };
  }
  if (kind === 'client_retour') {
    const r = await c.query(`UPDATE deposit_moves SET closed = true WHERE id = $1 AND kind = 'client' AND NOT closed RETURNING cust, ref, n, amount`, [String(b.id || '')]);
    if (!r.rows[0]) throw new HttpError(409, 'Cette consigne est déjà rendue');
    const x = r.rows[0];
    await c.query(`INSERT INTO deposit_moves(kind, n, amount, cust, ref, closed, who, staff_id) VALUES ('client_retour',$1,$2,$3,$4,true,$5,$6)`, [-x.n, -x.amount, x.cust, x.ref, u.short, u.id]);
    await logLine(c, u, 'supplier', 'Consigne rendue au client · ' + x.cust + ' · ' + x.amount + ' F');
    return;
  }
  bad('Mouvement de consigne inconnu.');
}

// ---------- routes ----------
export function supplierRoutes(app: FastifyInstance): void {
  const p = (req: any) => (req.params || {}) as Record<string, string>;
  readRoute(app, '/api/suppliers', canSee, async u => overview(u));
  // what is owed and paid: managers only
  readRoute(app, '/api/suppliers/:id/ledger', admin, async (_u, req) => ledger(p(req).id));
  writeRoute(app, '/api/suppliers', canSee, (c, u, req) => saveSupplier(c, u, req.body), ['suppliers']);
  writeRoute(app, '/api/suppliers/:id/archive', canSee, (c, u, req) => archiveSupplier(c, u, p(req).id), ['suppliers']);
  writeRoute(app, '/api/suppliers/:id/pay', admin, (c, u, req) => pay(c, u, p(req).id, req.body), ['suppliers']);
  writeRoute(app, '/api/purchases', canSee, (c, u, req) => createPo(c, u, req.body), ['suppliers']);
  writeRoute(app, '/api/purchases/:id/receive', canSee, (c, u, req) => receivePo(c, u, p(req).id, req.body), ['suppliers', 'stock']);
  writeRoute(app, '/api/purchases/:id/cancel', canSee, (c, u, req) => cancelPo(c, u, p(req).id), ['suppliers']);
  writeRoute(app, '/api/purchases/:id/close', canSee, (c, u, req) => closePo(c, u, p(req).id), ['suppliers']);
  readRoute(app, '/api/deposits', canSee, async () => deposits());
  writeRoute(app, '/api/deposits', canSee, (c, u, req) => depositMove(c, u, req.body), ['suppliers']);
}
