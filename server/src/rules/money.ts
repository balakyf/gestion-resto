import { HttpError, has, type Rule, type Ctx } from './types.js';
import { forbid } from './basic.js';
import { currentShiftId } from '../changes.js';
import type { Client } from '../db.js';
import { deductLines, stockChanged } from '../stock.js';
import { orderRef } from './order.js';
import { tillSums } from '../cash.js';
import { newTicketNo } from '../codes.js';

type Line = { uid?: string; id?: string; dest?: string; name: string; qty: number; detail?: string; variant?: unknown; unit: number; status?: string };

/** Lines and total of an open order, exactly as the cashier bills it. */
export function billOf(o: any): { lines: Line[]; total: number } {
  const lines: Line[] = (o.lines || []).filter((l: Line) => l.status !== 'draft' && l.status !== 'cancelled')
    .map((l: Line) => ({ ...(l.uid ? { uid: String(l.uid) } : {}), id: String(l.id || ''), dest: l.dest === 'bar' ? 'bar' : 'cuisine', name: String(l.name), qty: Number(l.qty) || 0, detail: String(l.detail || ''), ...(typeof l.variant === 'string' ? { variant: l.variant } : {}), unit: Math.round(Number(l.unit) || 0) }));
  if (o.fee) lines.push({ id: 'fee', dest: 'cuisine', name: 'Frais de livraison', qty: 1, detail: '', unit: Math.round(Number(o.fee)) });
  const sub = lines.reduce((a, l) => a + l.qty * l.unit, 0);
  return { lines, total: Math.max(0, sub - Math.round(Number(o.discount?.amount) || 0)) };
}

async function shiftRow(c: Client, id?: number) {
  const r = id ? await c.query('SELECT * FROM shifts WHERE id = $1', [id]) : await c.query('SELECT * FROM shifts ORDER BY id DESC LIMIT 1 FOR UPDATE');
  return r.rows[0];
}

export const shiftValue = (s: any) => s && ({
  id: s.id, openedAt: new Date(s.opened_at).getTime(), openedBy: s.opened_by, float: s.float, closed: !!s.closed_at,
  ...(s.closed_at ? { closedAt: new Date(s.closed_at).getTime(), closedBy: s.closed_by, counted: s.counted_total, countedDetail: s.counted, expected: s.expected, gap: s.gap,
    ...(s.cash_sales != null ? { cashSales: s.cash_sales, movesIn: s.moves_in, movesOut: s.moves_out } : {}) } : {}),
});
export const shiftRev = (s: any) => s.id * 1000 + s.rev;

/** float + cash payments + cash put in − cash taken out */
export async function expectedCash(c: Client, shiftId: number): Promise<number> {
  return (await tillSums(c, shiftId)).expected;
}

export const shiftRule: Rule = {
  prefix: 'shift',
  async load(c) { const s = await shiftRow(c); return s ? { value: shiftValue(s), rev: shiftRev(s) } : undefined; },
  async check(ctx, _key, before, after) {
    if (!has(ctx.user, 'caisse', 'admin')) forbid();
    if (!after) throw new HttpError(400, 'Action impossible sur la caisse');
    const open = before && !before.value.closed;
    if (!after.closed && open) throw new HttpError(409, 'Une caisse est déjà ouverte');
    if (after.closed && !open) throw new HttpError(400, 'Aucune caisse ouverte');
    if (after.closed && !Number.isFinite(Number(after.counted))) throw new HttpError(400, 'Indiquez le montant compté');
  },
  async save(ctx, _key, v, before) {
    const c = ctx.c;
    if (!v.closed) {
      const r = await c.query('INSERT INTO shifts(opened_by, float) VALUES ($1,$2) RETURNING *', [ctx.user.short, Math.max(0, Math.round(Number(v.float) || 0))]);
      ctx.assigned.shift = shiftValue(r.rows[0]);
      return { value: shiftValue(r.rows[0]), rev: shiftRev(r.rows[0]) };
    }
    const id = before!.value.id, counted = Math.round(Number(v.counted)), t = await tillSums(c, id), expected = t.expected;
    const r = await c.query(`UPDATE shifts SET closed_at = now(), closed_by = $2, counted = $3, counted_total = $4, expected = $5, gap = $6, cash_sales = $7, moves_in = $8, moves_out = $9, rev = rev + 1 WHERE id = $1 RETURNING *`,
      [id, ctx.user.short, JSON.stringify(v.countedDetail ?? null), counted, expected, counted - expected, t.cashSales, t.movesIn, t.movesOut]);
    ctx.assigned.shift = shiftValue(r.rows[0]);
    return { value: shiftValue(r.rows[0]), rev: shiftRev(r.rows[0]) };
  },
};

const paidValue = (row: any) => ({ ...row.record, status: row.status });

export const paidRule: Rule = {
  prefix: 'paid:',
  async load(c, key) {
    const r = await c.query('SELECT record, status, rev FROM payments WHERE id = $1 FOR UPDATE', [key.slice(5)]);
    return r.rows[0] ? { value: paidValue(r.rows[0]), rev: r.rows[0].rev } : undefined;
  },
  async check(ctx: Ctx, key, before, after) {
    if (after === undefined) throw new HttpError(403, 'Un ticket encaissé ne se supprime pas');
    if (before) {
      const mgr = has(ctx.user, 'admin') ? ctx.user : await ctx.authUser();
      if (!mgr || !has(mgr, 'admin')) throw new HttpError(403, ctx.cs.auth ? 'Identifiant ou mot de passe du manager incorrect' : 'Seul le manager peut annuler un ticket encaissé');
      const { status, cancelReason } = after;
      if (status !== 'cancelled' || before.value.status === 'cancelled') throw new HttpError(403, 'Un ticket encaissé ne se modifie pas, il s’annule');
      if (!String(cancelReason || '').trim()) throw new HttpError(400, 'Indiquez le motif de l’annulation');
      return { ...before.value, status: 'cancelled', cancelReason: String(cancelReason).trim(), cancelledBy: mgr.short, cancelledAt: Date.now() };
    }
    if (!has(ctx.user, 'caisse', 'admin')) throw new HttpError(403, 'Seule la caisse peut encaisser');
    if (after.onTab) throw new HttpError(400, 'Les ardoises ne sont pas encore disponibles');
    const twice = Object.keys(ctx.cs.set).filter(k => k.startsWith('paid:') && !ctx.current[k] && (ctx.cs.set[k] as any)?.src === after.src);
    if (twice.length > 1) throw new HttpError(400, 'Une addition ne s’encaisse qu’une fois');
    const shiftId = await currentShiftId(ctx.c, true);
    if (!shiftId) throw new HttpError(400, 'Ouvrez la caisse avant d’encaisser');
    const okey = 'order:' + String(after.src || '');
    const order = ctx.current[okey];
    if (!order || !ctx.next[okey]?.deleted) throw new HttpError(400, 'La commande de cette addition est introuvable');
    const { lines, total } = billOf(order.value);
    const recv = Math.round(Number(after.recv) || 0);
    if (recv < total) throw new HttpError(400, 'Montant reçu insuffisant');
    return { ...after, id: key.slice(5), lines, discount: order.value.discount || null, recv, total, change: recv - total, shiftId, cashier: ctx.user.short, status: 'paid' };
  },
  async save(ctx, key, v, before) {
    const id = key.slice(5);
    if (before) {
      await ctx.c.query(`UPDATE payments SET status = 'cancelled', record = $2, rev = rev + 1 WHERE id = $1`, [id, v]);
      return { value: v, rev: before.rev + 1 };
    }
    const t = await ctx.c.query(`SELECT (extract(epoch from now())*1000)::bigint AS now`);
    const value = { ...v, ticket: await newTicketNo(ctx.c), paidAt: Number(t.rows[0].now) };
    await ctx.c.query('INSERT INTO payments(id, ticket_no, shift_id, total, cash, status, record, cashier) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [id, value.ticket, v.shiftId, v.total, v.total, 'paid', value, v.cashier]);
    // whatever the kitchen or the bar did not mark ready leaves their stock now, as sold
    const order = ctx.current['order:' + String(v.src || '')]?.value;
    if (order && await deductLines(ctx.c, order.lines || [], ctx.user, 'Ticket ' + value.ticket + ' · ' + orderRef(String(v.src), order))) ctx.after.push(stockChanged);
    ctx.assigned[key] = { ticket: value.ticket, paidAt: value.paidAt, total: v.total, change: v.change, cashier: v.cashier, lines: v.lines, discount: v.discount };
    return { value, rev: 1 };
  },
};
