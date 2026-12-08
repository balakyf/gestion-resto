// Late sales: tickets the manager types in afterwards, when the till could not record them (no internet, a power
// cut). Each one is a normal ticket: a ticket number, the menu prices, the sold items leave the stock, and it counts
// in the reports on the day and hour it really happened (paid_at is that time, not the time it was typed in).
// The money: when the sale happened during the cash session that is still open, its cash is in that drawer, so it
// joins that session and the closing count expects it. Otherwise it joins no session (shift_id null), so a session
// already closed never changes. The record carries `late` (who typed it, when, a note) so every screen can tell.
// Prices come from the menu (qr.ts `priced`); this file is not imported by the rules, so it cannot make a loop.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser, type User } from './auth.js';
import { HttpError, has } from './rules/types.js';
import { announce } from './applied.js';
import { deductLines, stockChanged } from './stock.js';
import { priced, read } from './qr.js';

const DAY = 86400000;
/** how far back a sale may be typed in */
export const LATE_MAX_DAYS = 31;

const bad = (m: string, status = 400): never => { throw new HttpError(status, m); };
const F = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';

type Line = { uid: string; id: string; dest: 'cuisine' | 'bar'; name: string; qty: number; detail: string; variant?: string; unit: number };

/** the lines typed in, checked against the menu and priced from it (never from a price the screen sends) */
async function linesOf(input: unknown, id: string): Promise<Line[]> {
  const raw: any[] = Array.isArray(input) ? input : [];
  if (!raw.length) bad('Ajoutez au moins un article.');
  if (raw.length > 60) bad('Trop de lignes pour un seul ticket.');
  const carte = (await read('carte')) || { cats: [], items: [] };
  return raw.map((l, i) => {
    const it = (carte.items || []).find((x: any) => x && x.id === String(l?.id) && !x.removed);
    if (!it) bad('Un article n’est plus à la carte : retirez-le du ticket.');
    const qty = Number(l.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 200) bad('Quantité invalide pour ' + it.name);
    const p = priced(it, l.sel && typeof l.sel === 'object' ? l.sel : {});
    const dest = (carte.cats || []).find((c: any) => c.id === it.cat)?.dest === 'bar' ? 'bar' : 'cuisine';
    return { uid: id + '-' + i, id: it.id, dest, name: it.name, qty, ...p };
  });
}

async function log(c: Client, u: User, text: string): Promise<void> {
  const s = await c.query('SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1');
  await c.query('INSERT INTO activity_log(staff_id, who, kind, text, shift_id) VALUES ($1,$2,$3,$4,$5)', [u.id, u.short, 'pay', text.slice(0, 500), s.rows[0]?.id ?? null]);
}

const when = (ms: number) => new Intl.DateTimeFormat('fr-FR', { timeZone: process.env.REPORT_TZ || process.env.TZ || 'Africa/Lome', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(ms);

/** the ticket as the till and the reports read it, plus whether it belongs to the open session (then screens hear of it) */
type Out = { ticket: any; rev: number; open: boolean; stock: boolean };

/** records a late sale; the same id sent again (a retry) gives back the first ticket and changes nothing */
export async function addLateSale(c: Client, u: User, b: any): Promise<Out> {
  const id = String(b?.id || '');
  if (!/^late-[A-Za-z0-9_-]{6,48}$/.test(id)) bad('Requête invalide');
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['paid:' + id]);
  const prev = await c.query('SELECT record, status FROM payments WHERE id = $1', [id]);
  if (prev.rows[0]) return { ticket: { ...prev.rows[0].record, status: prev.rows[0].status }, rev: 0, open: false, stock: false };

  const now = Date.now(), at = Math.round(Number(b.at));
  if (!Number.isFinite(at) || at <= 0) bad('Indiquez la date et l’heure de la vente.');
  if (at > now + 60000) bad('La vente est dans le futur.');
  if (at < now - LATE_MAX_DAYS * DAY) bad('Une vente de plus de ' + LATE_MAX_DAYS + ' jours ne peut plus être ajoutée.');
  const lines = await linesOf(b.lines, id);
  const total = lines.reduce((a, l) => a + l.qty * l.unit, 0);
  const w = b.w == null || b.w === '' ? null : String(b.w);
  if (w && !(await c.query('SELECT 1 FROM staff WHERE id = $1', [w])).rows[0]) bad('Serveur inconnu.');
  const g = Math.round(Number(b.g) || 0);
  if (g < 0 || g > 200) bad('Nombre de couverts invalide.');
  const note = String(b.note || '').trim().slice(0, 300);

  // the open session takes the sale only if it was already open then: the cash went into its drawer
  const s = (await c.query('SELECT id, opened_at FROM shifts WHERE closed_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE')).rows[0];
  const shiftId: number | null = s && at >= new Date(s.opened_at).getTime() ? s.id : null;

  const n = (await c.query(`SELECT nextval('ticket_seq')::int AS n`)).rows[0].n;
  const ticket = {
    id, src: '', zone: 'Saisie après coup', w, g: g || 1, at, mode: 'print', lines, discount: null,
    recv: total, total, change: 0, shiftId, cashier: u.short, status: 'paid', ticket: n, paidAt: at,
    late: { by: u.short, at: now, ...(note ? { note } : {}) },
  };
  await c.query('INSERT INTO payments(id, ticket_no, shift_id, total, cash, status, record, paid_at, cashier) VALUES ($1,$2,$3,$4,$5,$6,$7,to_timestamp($8::double precision / 1000),$9)',
    [id, n, shiftId, total, total, 'paid', ticket, at, u.short]);
  const stock = await deductLines(c, lines, u, 'Ticket ' + n + ' · saisi après coup');
  await log(c, u, 'Vente ajoutée après coup · ticket ' + n + ' du ' + when(at) + ' · ' + F(total) + (shiftId ? ' · comptée dans la caisse ouverte' : ' · hors caisse') + (note ? ' · ' + note : ''));
  return { ticket, rev: 1, open: shiftId != null, stock };
}

/** cancels a late sale, as the manager cancels any ticket: it stays on record, out of the totals */
export async function cancelLateSale(c: Client, u: User, id: string, reason: unknown): Promise<Out> {
  const why = String(reason || '').trim().slice(0, 300);
  if (!why) bad('Indiquez le motif de l’annulation.');
  const r = (await c.query('SELECT record, status, rev, shift_id FROM payments WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!r || !r.record?.late) throw new HttpError(404, 'Vente introuvable');
  if (r.status === 'cancelled') return { ticket: { ...r.record, status: 'cancelled' }, rev: 0, open: false, stock: false };
  const record = { ...r.record, status: 'cancelled', cancelReason: why, cancelledBy: u.short, cancelledAt: Date.now() };
  await c.query(`UPDATE payments SET status = 'cancelled', record = $2, rev = rev + 1 WHERE id = $1`, [id, record]);
  const open = r.shift_id != null && !!(await c.query('SELECT 1 FROM shifts WHERE id = $1 AND closed_at IS NULL', [r.shift_id])).rows[0];
  await log(c, u, 'Vente ajoutée après coup annulée · ticket ' + r.record.ticket + ' · ' + F(r.record.total) + ' · ' + why);
  return { ticket: record, rev: r.rev + 1, open, stock: false };
}

/** the late sales of the last weeks, newest sale first */
export async function listLateSales(): Promise<any[]> {
  const r = await pool.query(`SELECT record, status FROM payments WHERE record ? 'late' AND paid_at > now() - make_interval(days => $1)
    ORDER BY paid_at DESC, ticket_no DESC LIMIT 300`, [LATE_MAX_DAYS + 1]);
  return r.rows.map(x => ({ ...x.record, status: x.status }));
}

export function lateSaleRoutes(app: FastifyInstance): void {
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (!has(req.user!, 'admin')) reply.code(403).send({ error: 'Seul le manager peut ajouter une vente après coup' });
  };
  const fail = (e: unknown, reply: FastifyReply) => { if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra }); throw e; };
  // a ticket of the open session reaches the till, the dashboard and the waiter's tablet like any other
  const tell = (o: Out) => {
    if (o.open) announce({ set: { ['paid:' + o.ticket.id]: { value: o.ticket, rev: o.rev } }, del: [] });
    if (o.stock) stockChanged();
  };

  app.get('/api/late-sales', { preHandler: guard }, async () => ({ sales: await listLateSales(), maxDays: LATE_MAX_DAYS }));
  app.post('/api/late-sales', { preHandler: guard }, async (req, reply) => {
    try { const o = await tx(c => addLateSale(c, req.user!, req.body)); tell(o); return { ok: true, sale: o.ticket }; }
    catch (e) { return fail(e, reply); }
  });
  app.post('/api/late-sales/:id/cancel', { preHandler: guard }, async (req, reply) => {
    try { const o = await tx(c => cancelLateSale(c, req.user!, (req.params as { id: string }).id, (req.body as { reason?: unknown } | null)?.reason)); tell(o); return { ok: true, sale: o.ticket }; }
    catch (e) { return fail(e, reply); }
  });
}
