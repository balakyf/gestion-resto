// Expenses: what the restaurant pays out, from the till or the bank, by category, with an optional photo of the
// receipt. They make up the charges of the profit and loss statement. An expense paid from the till also leaves
// the drawer as a cash move (server/src/cash.ts, when the till module is installed), so the closing count is right.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser, type User } from './auth.js';
import { HttpError, has } from './rules/types.js';
import { businessToday, type Range } from './reports.js';

export const EXP_CATS: [string, string][] = [
  ['achats', 'Achats cuisine'], ['fournisseurs', 'Fournisseurs boissons'], ['factures', 'Électricité & eau'], ['energie', 'Gaz & charbon'],
  ['transport', 'Transport'], ['entretien', 'Entretien'], ['salaires', 'Salaires & avances'], ['divers', 'Divers'],
];
export const SRCS = ['caisse', 'banque'] as const;
const MAX_PHOTO = 4 * 1024 * 1024;

export const canSeeExpenses = (u: User) => has(u, 'admin');

type CashApi = {
  addCashMove(c: Client, u: User, m: { kind: 'out'; reason: 'depense'; label: string; amount: number; expenseId: string }): Promise<unknown>;
  announceMoves(list: unknown[]): void;
  cancelCashMove(c: Client, id: string, u: User, reason: string): Promise<unknown>;
};
/** the till's cash moves, when that module is part of the build */
let cashApi: Promise<CashApi | null> | null = null;
export function cash(): Promise<CashApi | null> {
  const spec = './cash.js';
  return (cashApi ||= import(spec).then((m: Partial<CashApi>) => (m.addCashMove && m.announceMoves && m.cancelCashMove ? m as CashApi : null), () => null));
}

const bad = (m: string): never => { throw new HttpError(400, m); };
const isDay = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));

export type Expense = {
  id: string; day: string; cat: string; label: string; amount: number; src: string; who: string; at: number; status: 'ok' | 'cancelled';
  ref: string; note: string; photo: boolean; cancelReason?: string; cancelledBy?: string; cancelledAt?: number;
};
const rowToExp = (r: any): Expense => ({
  id: r.id, day: r.d, cat: r.cat, label: r.label, amount: r.amount, src: r.src, who: r.who || '', at: Number(r.at), status: r.status === 'cancelled' ? 'cancelled' : 'ok',
  ref: r.ref || '', note: r.note || '', photo: !!r.has_photo,
  ...(r.status === 'cancelled' ? { cancelReason: r.cancel_reason || '', cancelledBy: r.cancelled_by || '', cancelledAt: Number(r.cat_at) } : {}),
});
const COLS = `id, to_char(day, 'YYYY-MM-DD') AS d, cat, label, amount, src, who, status, ref, note, has_photo,
  (extract(epoch from created_at) * 1000)::bigint AS at, cancel_reason, cancelled_by, (extract(epoch from cancelled_at) * 1000)::bigint AS cat_at`;

export async function listExpenses(range: Range): Promise<Expense[]> {
  const r = await pool.query(`SELECT ${COLS} FROM expenses WHERE day BETWEEN $1 AND $2 ORDER BY day DESC, created_at DESC LIMIT 5000`, [range.from, range.to]);
  return r.rows.map(rowToExp);
}

/** charges of a range by category, cancelled expenses left out */
export async function expenseTotals(range: Range): Promise<Record<string, number>> {
  const r = await pool.query(`SELECT cat, SUM(amount)::bigint AS amount FROM expenses WHERE status = 'ok' AND day BETWEEN $1 AND $2 GROUP BY cat`, [range.from, range.to]);
  return Object.fromEntries(r.rows.map(x => [x.cat, Number(x.amount)]));
}

function parsePhoto(p: unknown): { mime: string; data: Buffer } | null {
  if (p == null || p === '') return null;
  const m = typeof p === 'string' ? /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(p) : null;
  if (!m) bad('Photo du reçu illisible : prenez-la à nouveau.');
  const data = Buffer.from(m![2], 'base64');
  if (data.length > MAX_PHOTO) bad('Photo du reçu trop lourde.');
  return { mime: m![1], data };
}

async function log(c: Client, u: User, text: string): Promise<void> {
  const s = await c.query('SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1');
  await c.query('INSERT INTO activity_log(staff_id, who, kind, text, shift_id) VALUES ($1,$2,$3,$4,$5)', [u.id, u.short, 'depense', text.slice(0, 500), s.rows[0]?.id ?? null]);
}
const F = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';

/** records an expense; the same id sent again (a retry) gives back the first one and changes nothing */
export async function addExpense(c: Client, u: User, b: any, today: string): Promise<{ expense: Expense; moves: unknown[]; again: boolean }> {
  const id = String(b?.id || '');
  if (!/^[A-Za-z0-9_-]{6,48}$/.test(id)) bad('Requête invalide');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['expense:' + id]);
  const prev = await c.query(`SELECT ${COLS} FROM expenses WHERE id = $1`, [id]);
  if (prev.rows[0]) return { expense: rowToExp(prev.rows[0]), moves: [], again: true };
  const amount = Math.round(Number(String(b.amount ?? '').replace(/\s/g, '')));
  if (!Number.isFinite(amount) || amount <= 0) bad('Indiquez le montant.');
  if (amount > 1e9) bad('Montant trop élevé.');
  const label = String(b.label || '').trim().slice(0, 160);
  if (!label) bad('Indiquez à quoi correspond la dépense.');
  const cat = String(b.cat || '');
  if (!EXP_CATS.some(x => x[0] === cat)) bad('Choisissez une catégorie.');
  const src = String(b.src || '');
  if (!(SRCS as readonly string[]).includes(src)) bad('Indiquez si la dépense est payée par la caisse ou la banque.');
  const day = b.day == null || b.day === '' ? today : String(b.day);
  if (!isDay(day)) bad('Date invalide.');
  if (day > today) bad('La date de la dépense est dans le futur.');
  const photo = parsePhoto(b.photo);
  const note = String(b.note || '').trim().slice(0, 500);
  await c.query(`INSERT INTO expenses(id, day, cat, label, amount, src, who, staff_id, note, has_photo) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, day, cat, label, amount, src, u.short, u.id, note || null, !!photo]);
  if (photo) await c.query('INSERT INTO expense_photos(id, mime, data) VALUES ($1,$2,$3)', [id, photo.mime, photo.data]);
  const moves: unknown[] = [];
  if (src === 'caisse') {
    const api = await cash();
    if (api) moves.push(await api.addCashMove(c, u, { kind: 'out', reason: 'depense', label, amount, expenseId: id }));
  }
  await log(c, u, 'Dépense · ' + label + ' · ' + F(amount) + (src === 'caisse' ? ' · payée par la caisse' : ' · payée par la banque'));
  const r = await c.query(`SELECT ${COLS} FROM expenses WHERE id = $1`, [id]);
  return { expense: rowToExp(r.rows[0]), moves, again: false };
}

export async function cancelExpense(c: Client, u: User, id: string, reason: unknown): Promise<{ expense: Expense; moves: unknown[] }> {
  const why = String(reason || '').trim().slice(0, 300);
  if (!why) bad('Indiquez le motif de l’annulation.');
  const r = await c.query(`SELECT ${COLS} FROM expenses WHERE id = $1 FOR UPDATE`, [id]);
  if (!r.rows[0]) throw new HttpError(404, 'Dépense introuvable');
  const e = rowToExp(r.rows[0]);
  if (e.status === 'cancelled') return { expense: e, moves: [] };
  const moves: unknown[] = [];
  if (e.src === 'caisse') {
    const api = await cash();
    const linked = api ? (await c.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'cash_moves' AND column_name = 'expense_id'`)).rows[0] : null;
    const mv = linked ? (await c.query(`SELECT id FROM cash_moves WHERE expense_id = $1 AND status = 'ok'`, [id])).rows[0] : null;
    if (api && mv) moves.push(await api.cancelCashMove(c, mv.id, u, why));
  }
  await c.query(`UPDATE expenses SET status = 'cancelled', cancel_reason = $2, cancelled_by = $3, cancelled_at = now() WHERE id = $1`, [id, why, u.short]);
  await log(c, u, 'Dépense annulée · ' + e.label + ' · ' + F(e.amount) + ' · ' + why);
  const n = await c.query(`SELECT ${COLS} FROM expenses WHERE id = $1`, [id]);
  return { expense: rowToExp(n.rows[0]), moves };
}

export function expenseRoutes(app: FastifyInstance): void {
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (!canSeeExpenses(req.user!)) reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
  };
  const fail = (e: unknown, reply: FastifyReply) => { if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra }); throw e; };

  app.get('/api/expenses', { preHandler: guard }, async (req, reply) => {
    const q = req.query as Record<string, unknown>, today = await businessToday();
    const from = isDay(q.from) ? q.from : today.slice(0, 8) + '01', to = isDay(q.to) ? q.to : today;
    if (to < from) return reply.code(400).send({ error: 'La date de fin est avant la date de début.' });
    return { from, to, today, cats: EXP_CATS, expenses: await listExpenses({ from, to }) };
  });
  app.post('/api/expenses', { preHandler: guard }, async (req, reply) => {
    try {
      const today = await businessToday();
      const out = await tx(c => addExpense(c, req.user!, req.body, today));
      if (out.moves.length) (await cash())?.announceMoves(out.moves);
      return { ok: true, expense: out.expense };
    } catch (e) { return fail(e, reply); }
  });
  app.post('/api/expenses/:id/cancel', { preHandler: guard }, async (req, reply) => {
    try {
      const out = await tx(c => cancelExpense(c, req.user!, (req.params as { id: string }).id, (req.body as { reason?: unknown } | null)?.reason));
      if (out.moves.length) (await cash())?.announceMoves(out.moves);
      return { ok: true, expense: out.expense };
    } catch (e) { return fail(e, reply); }
  });
  app.get('/api/expenses/:id/photo', { preHandler: guard }, async (req, reply) => {
    const r = await pool.query('SELECT mime, data FROM expense_photos WHERE id = $1', [(req.params as { id: string }).id]);
    if (!r.rows[0]) return reply.code(404).send({ error: 'Pas de photo pour cette dépense' });
    return reply.header('content-type', r.rows[0].mime).header('cache-control', 'private, max-age=86400').send(r.rows[0].data);
  });
}
