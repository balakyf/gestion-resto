// Cash moves: money taken out of the drawer (market, bank deposit, expense) or put in (change, what is left
// from the market) while the till is open. Each is signed, counted in what the drawer should hold at closing,
// and shown on the Z report. A move is never edited or deleted: the manager cancels it, with a reason.
import type { Client } from './db.js';
import type { User } from './auth.js';
import { HttpError, has, type Ctx, type Rule } from './rules/types.js';
import { currentShiftId } from './till.js';
import { announce } from './applied.js';

export const MOVE_REASONS = {
  out: { marche: 'Achat au marché', banque: 'Dépôt à la banque', depense: 'Dépense', autre: 'Autre sortie' },
  in: { monnaie: 'Appoint de monnaie', retour: 'Reste du marché', autre: 'Autre apport' },
} as const;
export type MoveKind = keyof typeof MOVE_REASONS;
/** reasons that need a few words to make sense on the report */
const NEEDS_LABEL = new Set(['depense', 'autre']);
export const MAX_MOVE = 100_000_000;

const bad = (m: string): never => { throw new HttpError(400, m); };
const fmt = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';

export const moveValue = (r: any) => ({
  id: r.id, shiftId: r.shift_id, kind: r.kind, reason: r.reason, label: r.label || '', amount: r.amount,
  who: r.who || '', ...(r.approved_by ? { approvedBy: r.approved_by } : {}), at: new Date(r.at).getTime(), status: r.status,
  ...(r.status === 'cancelled' ? { cancelReason: r.cancel_reason || '', cancelledBy: r.cancelled_by || '', cancelledAt: r.cancelled_at ? new Date(r.cancelled_at).getTime() : null } : {}),
  ...(r.expense_id ? { expenseId: r.expense_id } : {}),
});

/** what the drawer of a till should hold, and where it comes from */
export async function tillSums(c: Client, shiftId: number): Promise<{ float: number; cashSales: number; tabCash: number; movesIn: number; movesOut: number; expected: number }> {
  const s = (await c.query('SELECT float FROM shifts WHERE id = $1', [shiftId])).rows[0];
  const p = (await c.query(`SELECT COALESCE(SUM(cash),0)::int AS cash FROM payments WHERE shift_id = $1 AND status = 'paid'`, [shiftId])).rows[0];
  const m = (await c.query(`SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'in'),0)::int AS i, COALESCE(SUM(amount) FILTER (WHERE kind = 'out'),0)::int AS o
    FROM cash_moves WHERE shift_id = $1 AND status = 'ok'`, [shiftId])).rows[0];
  // tabs settled in cash on this till
  const t = (await c.query(`SELECT COALESCE(SUM(amount),0)::int AS cash FROM tab_entries WHERE shift_id = $1 AND kind = 'payment' AND method = 'cash'`, [shiftId])).rows[0];
  const float = s ? s.float : 0;
  return { float, cashSales: p.cash, tabCash: t.cash, movesIn: m.i, movesOut: m.o, expected: float + p.cash + t.cash + m.i - m.o };
}

type MoveInput = { id?: string; kind: unknown; reason: unknown; label?: unknown; amount: unknown; expenseId?: string | null };

/** checks a new move against the open till; returns the till it goes to */
async function validate(c: Client, v: MoveInput): Promise<{ shiftId: number; kind: MoveKind; reason: string; label: string; amount: number }> {
  const kind = v.kind === 'in' || v.kind === 'out' ? v.kind : bad('Mouvement de caisse invalide');
  const reason = typeof v.reason === 'string' && v.reason in MOVE_REASONS[kind] ? v.reason : bad('Choisissez le motif du mouvement');
  const amount = typeof v.amount === 'number' && Number.isInteger(v.amount) && v.amount > 0 && v.amount <= MAX_MOVE ? v.amount : bad('Montant invalide');
  const label = String(v.label ?? '').trim().slice(0, 160);
  if (NEEDS_LABEL.has(reason) && !label) bad('Précisez le motif du mouvement');
  const shiftId = await currentShiftId(c, true);
  if (!shiftId) bad('Ouvrez la caisse avant d’enregistrer un mouvement');
  if (kind === 'out') {
    const { expected } = await tillSums(c, shiftId!);
    if (amount > expected) bad('Le tiroir ne contient que ' + fmt(Math.max(0, expected)) + ' : retrait impossible');
  }
  return { shiftId: shiftId!, kind, reason, label, amount };
}

async function insert(c: Client, id: string, who: User, approvedBy: string | null, m: Awaited<ReturnType<typeof validate>>, expenseId: string | null) {
  const r = await c.query(`INSERT INTO cash_moves(id, shift_id, kind, reason, label, amount, who, staff_id, approved_by, expense_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [id, m.shiftId, m.kind, m.reason, m.label, m.amount, who.short, who.id, approvedBy, expenseId]);
  return r.rows[0];
}

/** for other modules (expenses paid from the till), inside their transaction; call announceMoves after the commit */
export async function addCashMove(c: Client, user: User, v: MoveInput): Promise<{ key: string; value: any; rev: number }> {
  const id = String(v.id || (v.expenseId ? 'exp-' + v.expenseId : 'mv-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)));
  const m = await validate(c, v);
  const row = await insert(c, id, user, null, m, v.expenseId ? String(v.expenseId) : null);
  return { key: 'move:' + id, value: moveValue(row), rev: row.rev };
}

/** cancels a move (its till must still be open); for other modules, inside their transaction */
export async function cancelCashMove(c: Client, id: string, by: User, reason: string): Promise<{ key: string; value: any; rev: number }> {
  const r = await c.query(`UPDATE cash_moves SET status = 'cancelled', cancel_reason = $3, cancelled_by = $2, cancelled_at = now(), rev = rev + 1
    WHERE id = $1 AND status = 'ok' AND shift_id = (SELECT id FROM shifts WHERE closed_at IS NULL) RETURNING *`, [id, by.short, String(reason || '').trim().slice(0, 200)]);
  if (!r.rows[0]) bad('Ce mouvement ne peut plus être annulé : sa caisse est clôturée');
  return { key: 'move:' + id, value: moveValue(r.rows[0]), rev: r.rows[0].rev };
}

/** pushes moves written outside a changeset to every screen */
export function announceMoves(list: { key: string; value: any; rev: number }[]): void {
  if (list.length) announce({ set: Object.fromEntries(list.map(x => [x.key, { value: x.value, rev: x.rev }])), del: [] });
}

/** the person approving a withdrawal: the cashier with « Faire une sortie de caisse », or a manager or
 *  colleague with that right whose password came with the change */
async function approver(ctx: Ctx): Promise<User> {
  if (has(ctx.user, 'admin') || ctx.user.perms.includes('tiroir')) return ctx.user;
  if (!ctx.cs.auth?.user) throw new HttpError(403, 'Mot de passe du manager requis pour une sortie de caisse');
  const m = await ctx.authUser('tiroir');
  if (!m) throw new HttpError(403, 'Identifiant ou mot de passe incorrect, ou ce compte ne peut pas faire de sortie de caisse');
  return m;
}

export const moveRule: Rule = {
  prefix: 'move:',
  async load(c, key) {
    const r = await c.query('SELECT * FROM cash_moves WHERE id = $1 FOR UPDATE', [key.slice(5)]);
    return r.rows[0] ? { value: moveValue(r.rows[0]), rev: r.rows[0].rev } : undefined;
  },
  async check(ctx, key, before, after) {
    if (!has(ctx.user, 'caisse', 'admin')) throw new HttpError(403, 'Seule la caisse enregistre les mouvements de caisse');
    if (after === undefined) throw new HttpError(403, 'Un mouvement de caisse ne se supprime pas, il s’annule');
    if (!after || typeof after !== 'object') bad('Mouvement de caisse invalide');
    if (before) {
      const b = before.value;
      if (after.status !== 'cancelled' || b.status === 'cancelled') throw new HttpError(403, 'Un mouvement de caisse ne se modifie pas, il s’annule');
      if (b.shiftId !== await currentShiftId(ctx.c, true)) bad('Ce mouvement ne peut plus être annulé : sa caisse est clôturée');
      if (b.expenseId) throw new HttpError(403, 'Ce retrait paie une dépense : annulez la dépense depuis le back-office');
      const mgr = has(ctx.user, 'admin') ? ctx.user : ctx.cs.auth?.user ? await ctx.authUser() : null;
      if (!mgr || !has(mgr, 'admin')) throw new HttpError(403, ctx.cs.auth?.user ? 'Identifiant ou mot de passe du manager incorrect' : 'Seul le manager peut annuler un mouvement de caisse');
      const why = String(after.cancelReason || '').trim();
      if (!why) bad('Indiquez le motif de l’annulation');
      return { ...b, status: 'cancelled', cancelReason: why.slice(0, 200), cancelledBy: mgr.short };
    }
    if (after.expenseId) throw new HttpError(403, 'Une dépense s’enregistre depuis le back-office');
    const m = await validate(ctx.c, after);
    const by = after.kind === 'out' ? await approver(ctx) : ctx.user;
    return { id: key.slice(5), ...m, who: ctx.user.short, approvedBy: by.id !== ctx.user.id ? by.short : null, status: 'ok' };
  },
  async save(ctx, key, v, before) {
    const id = key.slice(5);
    if (before) {
      const r = await ctx.c.query(`UPDATE cash_moves SET status = 'cancelled', cancel_reason = $2, cancelled_by = $3, cancelled_at = now(), rev = rev + 1 WHERE id = $1 RETURNING *`,
        [id, v.cancelReason, v.cancelledBy]);
      const value = moveValue(r.rows[0]);
      ctx.assigned[key] = value;
      return { value, rev: r.rows[0].rev };
    }
    const row = await insert(ctx.c, id, ctx.user, v.approvedBy, v, null);
    const value = moveValue(row);
    ctx.assigned[key] = value;
    return { value, rev: row.rev };
  },
};

/** the moves of a till, oldest first */
export async function movesOf(c: Pick<Client, 'query'>, shiftId: number) {
  return (await c.query('SELECT * FROM cash_moves WHERE shift_id = $1 ORDER BY at, id', [shiftId])).rows;
}
