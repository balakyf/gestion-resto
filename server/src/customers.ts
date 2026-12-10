// Customers: a directory kept in the shared state (client:<id>), seen by the back-office and the till only,
// their visits and spending from the tickets they were attached to, and the messages (SMS, WhatsApp) sent to them.
import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import type { User } from './auth.js';
import { HttpError, has, type Rule } from './rules/types.js';
import { addRule } from './rules/index.js';
import { addSection } from './snapshot.js';
import { bad, readRoute, str, writeRoute } from './rest.js';
import { lockTab, tabBalance } from './tabs.js';

/** who sees customers' names and numbers */
export const seesClients = (u: User) => has(u, 'admin', 'caisse');
const admin = (u: User) => has(u, 'admin');

/** a phone number as dialled from Togo: digits only, without the +228 country code */
export const telDigits = (t: unknown) => { const d = String(t ?? '').replace(/\D/g, ''); return d.length === 11 && d.startsWith('228') ? d.slice(3) : d; };

export const clientRule: Rule = {
  prefix: 'client:',
  async check(ctx, key, before, after) {
    if (!seesClients(ctx.user)) throw new HttpError(403, 'Action non autorisée pour ce compte');
    if (after === undefined) {
      if (!admin(ctx.user)) throw new HttpError(403, 'Seul le manager peut supprimer un client');
      // a client who still owes (or is owed) on their tab stays, so the till can settle it
      const tab = 'client:' + key.slice(7);
      await lockTab(ctx.c, tab);
      const owed = await tabBalance(ctx.c, tab);
      const f = String(Math.abs(owed)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' F';
      if (owed > 0) throw new HttpError(400, 'Ce client doit encore ' + f + ' sur son ardoise : réglez-la avant de le supprimer');
      if (owed < 0) throw new HttpError(400, 'Ce client a un avoir de ' + f + ' sur son ardoise : soldez-le avant de le supprimer');
      // a ticket still on their tab could be cancelled later: the credit it gives back needs the account
      const open = await ctx.c.query(`SELECT p.ticket_no FROM tab_entries e JOIN payments p ON p.id = e.payment_id
        WHERE e.tab_id = $1 AND e.kind = 'charge' AND p.status = 'paid' ORDER BY p.ticket_no LIMIT 1`, [tab]);
      if (open.rows[0]) throw new HttpError(400, 'Ce client a des tickets passés sur son ardoise (n° ' + open.rows[0].ticket_no + '…) : il reste au répertoire pour qu’une annulation lui soit recréditée');
      return;
    }
    if (!after || typeof after !== 'object') throw new HttpError(400, 'Client invalide');
    const name = str(after.name, 80);
    if (!name) throw new HttpError(400, 'Indiquez le nom du client');
    const tel = telDigits(after.tel);
    if (tel && (tel.length < 8 || tel.length > 15)) throw new HttpError(400, 'Numéro de téléphone invalide');
    const birthday = typeof after.birthday === 'string' && /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(after.birthday) ? after.birthday : '';
    const tags = Array.isArray(after.tags) ? [...new Set(after.tags.map((t: unknown) => str(t, 30)).filter(Boolean))].slice(0, 8) : [];
    return {
      id: key.slice(7), name, tel, wa: !!after.wa && !!tel, optin: !!after.optin && !!tel, tags, birthday, note: str(after.note, 300),
      since: before?.value?.since || (typeof after.since === 'number' ? after.since : Date.now()),
    };
  },
};
addRule(clientRule);

addSection(async (user, revs, data) => {
  data.clients = [];
  if (!seesClients(user)) return;
  const r = await pool.query(`SELECT key, value, rev FROM entities WHERE key LIKE 'client:%' ORDER BY value->>'name'`);
  for (const row of r.rows) { data.clients.push(row.value); revs[row.key] = row.rev; }
});

/** visits, spending and last visit, from the tickets the till attached to each customer */
async function stats() {
  const r = await pool.query(`SELECT record->>'client' AS id, count(*)::int AS visits, SUM(total)::int AS spent, (extract(epoch from max(paid_at))*1000)::bigint AS last
    FROM payments WHERE status = 'paid' AND record->>'client' IS NOT NULL GROUP BY 1`);
  const out: Record<string, { visits: number; spent: number; last: number }> = {};
  for (const x of r.rows) out[x.id] = { visits: x.visits, spent: x.spent, last: Number(x.last) };
  return { stats: out };
}

export const CHANNELS = ['whatsapp', 'sms'];

export function customerRoutes(app: FastifyInstance): void {
  readRoute(app, '/api/customers/stats', admin, async () => stats());
  readRoute(app, '/api/customers/campaigns', admin, async () => {
    const r = await pool.query(`SELECT id, (extract(epoch from at)*1000)::bigint AS at, channel, audience, message, n, who FROM campaigns ORDER BY id DESC LIMIT 30`);
    return { campaigns: r.rows.map((x: any) => ({ ...x, id: String(x.id), at: Number(x.at) })) };
  });
  // the messages leave from the manager's phone (WhatsApp and SMS links): the server keeps what was sent to how many
  writeRoute(app, '/api/customers/campaigns', admin, async (c, u, req) => {
    const b = (req.body || {}) as any;
    const channel = CHANNELS.includes(b.channel) ? b.channel : bad('Choisissez WhatsApp ou SMS.');
    const message = String(b.message || '').trim().slice(0, 1000) || bad('Écrivez le message.');
    const n = Math.round(Number(b.n));
    if (!Number.isInteger(n) || n <= 0 || n > 100000) bad('Aucun destinataire.');
    const r = await c.query('INSERT INTO campaigns(channel, audience, message, n, who) VALUES ($1,$2,$3,$4,$5) RETURNING id', [channel, str(b.audience, 60), message, n, u.short]);
    return { id: String(r.rows[0].id) };
  }, ['clients']);
}
