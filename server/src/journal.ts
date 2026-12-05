// Journal d'activité: everything the screens and the server wrote to the activity log, filtered by day, kind,
// person and text, newest first, a page at a time.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { pool } from './db.js';
import { requireUser } from './auth.js';
import { has } from './rules/types.js';
import { DAY_START, REPORT_TZ, parseRange } from './reports.js';

/** kinds of events by family, as the journal's filter shows them */
export const GROUPS: Record<string, string[]> = {
  service: ['send', 'kds', 'call', 'unavail', 'take', 'qr'],
  caisse: ['pay', 'discount', 'cancel', 'shift', 'out', 'in', 'cash', 'tab'],
  gestion: ['mgr', 'menu', 'staff', 'floor', 'settings'],
  stock: ['stock'],
  depense: ['depense'],
};
const KNOWN = Object.values(GROUPS).flat();

export function journalRoutes(app: FastifyInstance): void {
  const guard = async (req: FastifyRequest, reply: FastifyReply) => {
    await requireUser(req, reply);
    if (reply.sent) return;
    if (!has(req.user!, 'admin')) reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
  };
  app.get('/api/journal', { preHandler: guard }, async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const range = await parseRange(q);
    if (typeof range === 'string') return reply.code(400).send({ error: range });
    const args: unknown[] = [range.from, range.to, DAY_START, REPORT_TZ];
    const where = [`at >= (($1::date + make_interval(hours => $3)) AT TIME ZONE $4)`, `at < ((($2::date + 1) + make_interval(hours => $3)) AT TIME ZONE $4)`];
    const g = String(q.group || '');
    if (g === 'autres') { args.push(KNOWN); where.push(`NOT (COALESCE(kind, '') = ANY($${args.length}))`); }
    else if (GROUPS[g]) { args.push(GROUPS[g]); where.push(`kind = ANY($${args.length})`); }
    if (q.who) { args.push(String(q.who)); where.push(`who = $${args.length}`); }
    if (q.q && String(q.q).trim()) {
      args.push('%' + String(q.q).trim().replace(/[\\%_]/g, m => '\\' + m) + '%');
      where.push(`(text ILIKE $${args.length} OR tid ILIKE $${args.length})`);
    }
    const before = Number(q.before);
    if (Number.isInteger(before) && before > 0) { args.push(before); where.push(`id < $${args.length}`); }
    const limit = Math.min(500, Math.max(1, Number(q.limit) || 200));
    const r = await pool.query(`SELECT id, (extract(epoch from at) * 1000)::bigint AS at, who, kind, text, tid FROM activity_log
      WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${limit + 1}`, args);
    const people = await pool.query(`SELECT DISTINCT who FROM activity_log WHERE ${where.slice(0, 2).join(' AND ')} AND who IS NOT NULL ORDER BY who`, args.slice(0, 4));
    return {
      from: range.from, to: range.to,
      events: r.rows.slice(0, limit).map(e => ({ id: Number(e.id), at: Number(e.at), who: e.who || '', kind: e.kind || '', text: e.text || '', tid: e.tid || '' })),
      more: r.rows.length > limit,
      people: people.rows.map(p => p.who),
    };
  });
}
