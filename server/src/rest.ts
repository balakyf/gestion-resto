// Small REST helpers shared by the team, supplier and customer modules.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser, type User } from './auth.js';
import { HttpError } from './rules/types.js';
import { broadcast } from './live.js';

export const bad = (m: string): never => { throw new HttpError(400, m); };
export const EXPENSE_WARNING = 'Enregistré, mais la dépense n’a pas pu être ajoutée au rapport : signalez-le.';
export const forbidden = (): never => { throw new HttpError(403, 'Action non autorisée pour ce compte'); };
export const num = (x: unknown): number => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x.replace(',', '.').replace(/\s/g, '')) : NaN);
export const str = (x: unknown, max = 200): string => String(x ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
export const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x + 'T00:00:00Z'));
export const isMonth = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);

/** the restaurant's clock (Lomé is on GMT all year); a service day starts at 06:00, so a shift ending at 01:00 counts on the day it began */
export const TZ = process.env.APP_TZ || 'Africa/Lome';
export const DAY_START_H = 6;
export async function serviceDay(c: Client | typeof pool = pool): Promise<string> {
  const r = await c.query(`SELECT to_char((now() AT TIME ZONE $1) - make_interval(hours => $2), 'YYYY-MM-DD') AS d`, [TZ, DAY_START_H]);
  return r.rows[0].d;
}
export const addDays = (day: string, n: number): string => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** the Monday of a day's week */
export const monday = (day: string): string => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));

/** writes an activity-log line, in the open till's service when there is one */
export async function logLine(c: Client, u: User, kind: string, text: string): Promise<void> {
  const s = await c.query('SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1');
  await c.query('INSERT INTO activity_log(staff_id, who, kind, text, shift_id) VALUES ($1,$2,$3,$4,$5)', [u.id, u.short, kind, text.slice(0, 500), s.rows[0]?.id ?? null]);
}

/** another part of the app may not be installed yet (it ships in its own update): write to it only when its table exists */
export async function tableExists(c: Client, name: string): Promise<boolean> {
  return !!(await c.query('SELECT to_regclass($1) AS t', ['public.' + name])).rows[0].t;
}

/** an expense line for the profit report, when the expenses module is there; false when its write failed (the
 *  answer then carries a warning for the manager) */
export async function addExpense(c: Client, u: User, e: { id: string; day: string; cat: string; label: string; amount: number; src: string; ref: string }): Promise<boolean> {
  if (!(await tableExists(c, 'expenses')) || e.amount <= 0) return true;
  return optional(c, `INSERT INTO expenses(id, day, cat, label, amount, src, who, staff_id, status, ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ok',$9)`,
    [e.id, e.day, e.cat, e.label.slice(0, 160), Math.round(e.amount), e.src, u.short, u.id, e.ref]);
}

/** a write to another module's table that must never undo this one: a failure is logged and skipped */
export async function optional(c: Client, sql: string, args: unknown[]): Promise<boolean> {
  await c.query('SAVEPOINT optional_write');
  try { await c.query(sql, args); await c.query('RELEASE SAVEPOINT optional_write'); return true; }
  catch (e) { await c.query('ROLLBACK TO SAVEPOINT optional_write'); console.error('optional write skipped:', (e as Error).message); return false; }
}

/** tells the screens that this module's data changed; they reload what they show */
let pending: Record<string, ReturnType<typeof setTimeout>> = {};
export function changed(type: string): void {
  clearTimeout(pending[type]);
  pending[type] = setTimeout(() => broadcast({ type }), 120);
}

type Handler = (c: Client, u: User, req: FastifyRequest) => Promise<unknown>;

export function errors(e: unknown, reply: FastifyReply) {
  if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra });
  throw e;
}

/** GET for accounts that pass `allow` */
export function readRoute(app: FastifyInstance, url: string, allow: (u: User) => boolean, fn: (u: User, req: FastifyRequest) => Promise<unknown>): void {
  app.get(url, { preHandler: requireUser }, async (req, reply) => {
    if (!allow(req.user!)) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    try { return await fn(req.user!, req); } catch (e) { return errors(e, reply); }
  });
}

/**
 * POST in one transaction. A retry after a lost answer carries the same x-request-id: it gets the first answer
 * and changes nothing. `notify` names the live message sent once committed.
 */
export function writeRoute(app: FastifyInstance, url: string, allow: (u: User) => boolean, fn: Handler, notify: string[] = ['people']): void {
  app.post(url, { preHandler: requireUser }, async (req, reply) => {
    const rid = String((req.headers['x-request-id'] as string) || '').slice(0, 80);
    // a stored answer is only given back to the same account, for the same address
    const key = 'rest:' + req.user!.id + ':' + req.url.split('?')[0] + ':' + rid;
    try {
      if (!allow(req.user!)) forbidden();
      let again = false;
      const resp = await tx(async c => {
        if (rid) {
          await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
          const prev = await c.query('SELECT response FROM applied_changesets WHERE id = $1', [key]);
          if (prev.rows[0]) { again = true; return prev.rows[0].response; }
        }
        const out = await fn(c, req.user!, req);
        const r = { ok: true, ...(out && typeof out === 'object' ? out : {}) };
        if (rid) await c.query('INSERT INTO applied_changesets(id, response) VALUES ($1,$2)', [key, JSON.stringify(r)]);
        return r;
      });
      if (!again) for (const t of notify) changed(t);
      return resp;
    } catch (e) {
      return errors(e, reply);
    }
  });
}
