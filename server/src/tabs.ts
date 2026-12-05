// Ardoises (tabs): a client or a member of staff takes a bill on credit. The bill is paid on the till as « sur
// ardoise » (a sale, no money in); the debt is settled later at the till, in full or in part, in cash, mobile
// money or by card, or kept back from the staff member's pay. Every change is a line in tab_entries.
import type { FastifyInstance } from 'fastify';
import { pool, type Client } from './db.js';
import { requireUser } from './auth.js';
import { HttpError, has, type Rule } from './rules/types.js';
import { currentShiftId } from './till.js';

export const PAY_METHODS = ['cash', 'momo', 'card'] as const;
export type PayMethod = typeof PAY_METHODS[number];
export const METHOD_LABEL: Record<string, string> = { cash: 'Espèces', momo: 'Mobile money', card: 'Carte', tab: 'Ardoise', payroll: 'Retenue sur la paie' };

const tabListeners: (() => void)[] = [];
/** live.ts tells the till and the back-office to reload tab balances */
export const onTabsChange = (fn: () => void) => { tabListeners.push(fn); };
export function tabsChanged(): void { for (const f of tabListeners) { try { f(); } catch (e) { console.error(e); } } }

const bad = (m: string): never => { throw new HttpError(400, m); };
const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';

/** a reference typed by the cashier (mobile money transaction id, card receipt number) */
export function cleanRef(method: string, ref: unknown, op: unknown): { ref: string; op: string } {
  const r = String(ref ?? '').trim().slice(0, 60), o = String(op ?? '').trim().slice(0, 40);
  if (method === 'momo' && !r) bad('Indiquez la référence de la transaction mobile money');
  return { ref: r, op: method === 'momo' ? o : '' };
}

/** one tab at a time: a payment, a charge and a deduction on the same tab wait for each other */
export const lockTab = (c: Client, tab: string) => c.query(`SELECT pg_advisory_xact_lock(hashtext('av:tab:' || $1))`, [tab]);

export async function tabBalance(c: Pick<Client, 'query'>, tab: string): Promise<number> {
  const r = await c.query(`SELECT COALESCE(SUM(CASE WHEN kind = 'charge' THEN amount ELSE -amount END),0)::int AS b FROM tab_entries WHERE tab_id = $1`, [tab]);
  return r.rows[0].b;
}

/** who a tab belongs to: a client of the directory or an active member of staff */
export async function tabOwner(c: Pick<Client, 'query'>, tab: string): Promise<{ id: string; name: string; kind: 'client' | 'staff' } | null> {
  if (tab.startsWith('staff:')) {
    const r = await c.query('SELECT record, status FROM staff WHERE id = $1', [tab.slice(6)]);
    const s = r.rows[0];
    return s && s.status === 'active' ? { id: tab, name: String(s.record?.name || ''), kind: 'staff' } : null;
  }
  if (tab.startsWith('client:')) {
    const r = await c.query('SELECT value FROM entities WHERE key = $1', [tab]);
    return r.rows[0] ? { id: tab, name: String(r.rows[0].value?.name || ''), kind: 'client' } : null;
  }
  return null;
}

export async function addTabEntry(c: Client, e: { tab: string; kind: 'charge' | 'payment' | 'deduction' | 'cancel'; amount: number; paymentId?: string | null; shiftId?: number | null; method?: string | null; ref?: string | null; who: string; staffId?: string | null; note?: string | null; uid?: string | null }) {
  const r = await c.query(`INSERT INTO tab_entries(tab_id, kind, amount, payment_id, shift_id, method, ref, who, staff_id, note, uid) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
    [e.tab, e.kind, e.amount, e.paymentId ?? null, e.shiftId ?? null, e.method ?? null, e.ref ?? null, e.who, e.staffId ?? null, e.note ?? null, e.uid ?? null]);
  return r.rows[0];
}

export const tabPayValue = (r: any) => ({
  id: r.uid, tab: r.tab_id, name: r.note || '', amount: r.amount, method: r.method, ref: r.ref || '',
  who: r.who || '', at: new Date(r.at).getTime(), shiftId: r.shift_id,
});

/** a debt settled at the till: `tabpay:<id>` { tab, amount, method, ref, op } */
export const tabPayRule: Rule = {
  prefix: 'tabpay:',
  async load(c, key) {
    const r = await c.query('SELECT * FROM tab_entries WHERE uid = $1', [key.slice(7)]);
    return r.rows[0] ? { value: tabPayValue(r.rows[0]), rev: 1 } : undefined;
  },
  async check(ctx, key, before, after) {
    if (!has(ctx.user, 'caisse', 'admin')) throw new HttpError(403, 'Seule la caisse encaisse les ardoises');
    if (before || after === undefined) throw new HttpError(403, 'Un règlement d’ardoise ne se modifie pas');
    if (!after || typeof after !== 'object') bad('Règlement invalide');
    const method = (PAY_METHODS as readonly string[]).includes(after.method) ? after.method as PayMethod : bad('Mode de paiement invalide');
    const amount = typeof after.amount === 'number' && Number.isInteger(after.amount) && after.amount > 0 ? after.amount : bad('Montant invalide');
    const { ref, op } = cleanRef(method, after.ref, after.op);
    const tab = String(after.tab || '');
    await lockTab(ctx.c, tab);
    const owner = await tabOwner(ctx.c, tab);
    if (!owner) bad('Ardoise introuvable');
    const shiftId = await currentShiftId(ctx.c, true);
    if (!shiftId) bad('Ouvrez la caisse avant d’encaisser');
    const bal = await tabBalance(ctx.c, tab);
    if (amount > bal) bad(bal > 0 ? 'L’ardoise de ' + owner!.name + ' n’est que de ' + fmt(bal) : 'L’ardoise de ' + owner!.name + ' est déjà soldée');
    return { id: key.slice(7), tab, name: owner!.name, amount, method, ref, ...(op ? { op } : {}), who: ctx.user.short, shiftId, balance: bal - amount };
  },
  async save(ctx, key, v) {
    const row = await addTabEntry(ctx.c, { tab: v.tab, kind: 'payment', amount: v.amount, shiftId: v.shiftId, method: v.method, ref: [v.op, v.ref].filter(Boolean).join(' · ') || null, who: ctx.user.short, staffId: ctx.user.id, note: v.name, uid: key.slice(7) });
    const value = tabPayValue(row);
    ctx.assigned[key] = { ...value, balance: v.balance };
    ctx.after.push(tabsChanged);
    return { value, rev: 1 };
  },
};

/** the debts settled on a till, for its expected cash and its report */
export async function tabPaysOf(c: Pick<Client, 'query'>, shiftId: number) {
  return (await c.query(`SELECT * FROM tab_entries WHERE shift_id = $1 AND kind = 'payment' AND uid IS NOT NULL ORDER BY at, id`, [shiftId])).rows.map(tabPayValue);
}

export function tabRoutes(app: FastifyInstance): void {
  const canSee = (u: any) => has(u, 'caisse', 'admin');
  /** every tab that has had a line, with its balance */
  app.get('/api/tabs', { preHandler: requireUser }, async (req, reply) => {
    if (!canSee(req.user!)) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    const r = await pool.query(`SELECT tab_id, COALESCE(SUM(CASE WHEN kind = 'charge' THEN amount ELSE -amount END),0)::int AS balance,
      (extract(epoch from max(at))*1000)::bigint AS last, (extract(epoch from max(at) FILTER (WHERE kind <> 'charge'))*1000)::bigint AS settled
      FROM tab_entries GROUP BY tab_id`);
    return { tabs: r.rows.map(x => ({ id: x.tab_id, balance: x.balance, last: Number(x.last), ...(x.settled ? { settled: Number(x.settled) } : {}) })) };
  });
  /** the lines of one tab, newest first */
  app.get('/api/tabs/:id', { preHandler: requireUser }, async (req, reply) => {
    if (!canSee(req.user!)) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    const id = String((req.params as Record<string, string>).id || '');
    const r = await pool.query(`SELECT e.*, p.ticket_no, p.record->>'src' AS src FROM tab_entries e LEFT JOIN payments p ON p.id = e.payment_id WHERE e.tab_id = $1 ORDER BY e.at DESC, e.id DESC LIMIT 200`, [id]);
    return {
      id, balance: await tabBalance(pool, id),
      entries: r.rows.map(x => ({ kind: x.kind, amount: x.amount, at: new Date(x.at).getTime(), method: x.method || '', ref: x.ref || '', who: x.who || '', note: x.note || '', ...(x.ticket_no ? { ticket: x.ticket_no, src: x.src } : {}) })),
    };
  });
}
