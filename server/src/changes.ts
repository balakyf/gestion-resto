import type { FastifyInstance } from 'fastify';
import { pool, tx, type Client } from './db.js';
import { requireUser, verifyCredentials, LockedError, type User } from './auth.js';
import { ruleFor } from './rules/index.js';
import { HttpError, type Changeset, type Ctx, type Current } from './rules/types.js';

export type Applied = { set: Record<string, { value: unknown; rev: number }>; del: string[] };
type Listener = (a: Applied) => void;
const listeners: Listener[] = [];
export const onApplied = (fn: Listener) => { listeners.push(fn); };

async function loadEntity(c: Client, key: string): Promise<Current> {
  const r = await c.query('SELECT value, rev FROM entities WHERE key = $1 FOR UPDATE', [key]);
  return r.rows[0] ? { value: r.rows[0].value, rev: r.rows[0].rev } : undefined;
}

/** the open till; `lock` holds it until the transaction ends, so a till close waits for (or is waited on by) a payment */
export async function currentShiftId(c: Client | typeof pool, lock = false): Promise<number | null> {
  const r = await c.query(`SELECT id FROM shifts WHERE closed_at IS NULL LIMIT 1${lock ? ' FOR SHARE' : ''}`);
  return r.rows[0]?.id ?? null;
}

function normalise(body: any): Changeset {
  if (!body || typeof body.id !== 'string' || !body.id) throw new HttpError(400, 'Requête invalide');
  return {
    id: body.id,
    base: body.base && typeof body.base === 'object' ? body.base : {},
    set: body.set && typeof body.set === 'object' ? body.set : {},
    del: Array.isArray(body.del) ? body.del.map(String) : [],
    events: Array.isArray(body.events) ? body.events : [],
    auth: body.auth,
  };
}

export async function applyChangeset(user: User, raw: unknown, ip?: string): Promise<{ revs: Record<string, number>; assigned: Record<string, unknown> }> {
  const cs = normalise(raw);
  const keys = [...new Set([...Object.keys(cs.set), ...cs.del])].sort();
  for (const k of keys) if (!ruleFor(k)) throw new HttpError(400, 'Donnée inconnue : ' + k);

  let applied: Applied | null = null;
  const afterCommit: (() => void)[] = [];
  const response = await tx(async c => {
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [cs.id]);
    const prev = await c.query('SELECT response FROM applied_changesets WHERE id = $1', [cs.id]);
    if (prev.rows[0]) return prev.rows[0].response;

    const current: Record<string, Current> = {};
    for (const k of keys) {
      const rule = ruleFor(k)!;
      current[k] = rule.load ? await rule.load(c, k) : await loadEntity(c, k);
    }
    const conflict = keys.filter(k => (cs.base[k] ?? null) !== (current[k]?.rev ?? null));
    if (conflict.length) throw new HttpError(409, 'Données modifiées ailleurs', { conflict });

    let authCache: Promise<User | null> | null = null;
    const ctx: Ctx = {
      c, user, cs, assigned: {}, touched: new Set(keys), next: {}, current, after: afterCommit,
      authUser: perm => (authCache ||= verifyCredentials(String(cs.auth?.user || ''), String(cs.auth?.password || ''), undefined, ip).catch(e => { throw e instanceof LockedError ? new HttpError(429, e.message) : e; })).then(u => (u && (!perm || u.perms.includes(perm)) ? u : null)),
    };
    const values: Record<string, unknown> = {};
    for (const k of keys) {
      const after = cs.del.includes(k) && !(k in cs.set) ? undefined : cs.set[k];
      ctx.next[k] = { value: after, deleted: after === undefined };
    }
    for (const k of keys) {
      const after = ctx.next[k].value;
      const replaced = await ruleFor(k)!.check(ctx, k, current[k], after);
      values[k] = replaced === undefined ? after : replaced;
    }

    const out: Applied = { set: {}, del: [] };
    const revs: Record<string, number> = {};
    for (const k of keys) {
      const rule = ruleFor(k)!, v = values[k];
      if (rule.save) {
        const r = await rule.save(ctx, k, v, current[k]);
        if (r) { out.set[k] = r; revs[k] = r.rev; } else out.del.push(k);
        continue;
      }
      if (v === undefined) {
        await c.query('DELETE FROM entities WHERE key = $1', [k]);
        out.del.push(k);
      } else {
        const rev = Number((await c.query(`SELECT GREATEST(nextval('rev_seq'), $1::bigint) AS rev`, [(current[k]?.rev ?? 0) + 1])).rows[0].rev);
        if (current[k]) {
          await c.query(`UPDATE entities SET value = $2, rev = $3, updated_at = now(), updated_by = $4 WHERE key = $1`, [k, JSON.stringify(v), rev, user.id]);
        } else {
          // another device created the same record a moment ago: a conflict, never an overwrite
          const ins = await c.query(`INSERT INTO entities(key, value, rev, updated_at, updated_by) VALUES ($1,$2,$3,now(),$4) ON CONFLICT (key) DO NOTHING RETURNING key`, [k, JSON.stringify(v), rev, user.id]);
          if (!ins.rows[0]) throw new HttpError(409, 'Données modifiées ailleurs', { conflict: [k] });
        }
        out.set[k] = { value: v, rev }; revs[k] = rev;
      }
    }

    const shiftId = await currentShiftId(c);
    for (const e of cs.events.slice(0, 20)) {
      if (!e || typeof e !== 'object') continue;
      await c.query('INSERT INTO activity_log(staff_id, who, kind, text, tid, shift_id) VALUES ($1,$2,$3,$4,$5,$6)',
        [user.id, user.short, String(e.kind || ''), String(e.text || '').slice(0, 500), e.tid ? String(e.tid) : null, shiftId]);
    }
    const resp = { revs, assigned: ctx.assigned };
    await c.query('INSERT INTO applied_changesets(id, response) VALUES ($1,$2)', [cs.id, JSON.stringify(resp)]);
    applied = out;
    return resp;
  });
  if (applied) for (const l of listeners) { try { l(applied); } catch (e) { console.error(e); } }
  for (const f of afterCommit) { try { f(); } catch (e) { console.error(e); } }
  return response;
}

export function changeRoutes(app: FastifyInstance): void {
  app.post('/api/changes', { preHandler: requireUser }, async (req, reply) => {
    try {
      return await applyChangeset(req.user!, req.body, req.ip);
    } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message, ...e.extra });
      throw e;
    }
  });
}
