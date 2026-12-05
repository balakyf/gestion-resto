// What the waiter tablet keeps besides orders: reservations, and a waiter's own sales history for their profile.
import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import { requireUser } from './auth.js';
import { addRule } from './rules/index.js';
import { addSection } from './snapshot.js';
import { HttpError, has, type Rule } from './rules/types.js';

const STATUS = ['upcoming', 'seated', 'noshow', 'cancelled'];
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (m: string): never => { throw new HttpError(400, m); };
/** today as AAAA-MM-JJ, in the restaurant's time zone (the server runs on the restaurant's clock) */
export const dayOf = (t: number) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

/** a reservation: who, how many, which table, which day and time; taken by anyone on the floor, the till or the back-office */
export const resaRule: Rule = {
  prefix: 'resa:',
  async check(ctx, key, before, after) {
    if (!has(ctx.user, 'tablette', 'caisse', 'admin')) throw new HttpError(403, 'Action non autorisée pour ce compte');
    if (after === undefined) {
      if (!has(ctx.user, 'admin')) throw new HttpError(403, 'Une réservation ne se supprime pas : annulez-la');
      return;
    }
    if (!after || typeof after !== 'object') bad('Réservation invalide');
    const name = str(after.name, 80), tel = str(after.tel, 30), table = str(after.table, 20), note = str(after.note, 300);
    if (!name) bad('Indiquez le nom du client');
    if (!tel) bad('Indiquez un numéro de téléphone');
    if (!table) bad('Choisissez une table');
    if (typeof after.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(after.day)) bad('Date de réservation invalide');
    if (typeof after.at !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(after.at)) bad('Heure de réservation invalide');
    if (!Number.isInteger(after.n) || after.n < 1 || after.n > 200) bad('Nombre de personnes invalide');
    if (!STATUS.includes(after.status)) bad('Réservation invalide');
    const id = key.slice('resa:'.length), b = before?.value;
    return {
      id, day: after.day, at: after.at, name, tel, n: after.n, table, note, status: after.status,
      by: b ? b.by : ctx.user.short, createdAt: b ? b.createdAt : Date.now(),
      ...(after.status !== 'upcoming' ? { doneBy: b && b.status === after.status ? b.doneBy : ctx.user.short, doneAt: b && b.status === after.status ? b.doneAt : Date.now() } : {}),
    };
  },
};

export function tabletRoutes(app: FastifyInstance): void {
  // the profile's history: what this waiter's tables paid, day by day, over the last 30 days
  app.get('/api/me/history', { preHandler: requireUser }, async req => {
    const r = await pool.query(
      `SELECT record FROM payments WHERE status = 'paid' AND record->>'w' = $1 AND paid_at > now() - interval '30 days' ORDER BY paid_at DESC LIMIT 2000`, [req.user!.id]);
    return {
      bills: r.rows.map(({ record: b }) => ({
        src: b.src, zone: b.zone || '', g: b.g || 0, at: b.at || b.paidAt, paidAt: b.paidAt, total: b.total, ticket: b.ticket,
        lines: (b.lines || []).map((l: any) => ({ name: l.name, qty: l.qty, unit: l.unit, detail: l.detail || '' })),
      })),
    };
  });
}

addRule(resaRule);
// reservations from yesterday on: older ones stay in the database but no screen needs them
addSection(async (_user, revs, data) => {
  data.resa = {};
  const r = await pool.query(`SELECT key, value, rev FROM entities WHERE key LIKE 'resa:%' AND value->>'day' >= $1`, [dayOf(Date.now() - 86400000)]);
  for (const { key, value, rev } of r.rows) { data.resa[key.slice(5)] = value; revs[key] = rev; }
});
