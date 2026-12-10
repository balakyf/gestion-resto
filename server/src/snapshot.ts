import type { FastifyInstance } from 'fastify';
import { pool } from './db.js';
import { requireUser, publicRecord, forViewer, type User } from './auth.js';
import { shiftValue, shiftRev } from './rules/money.js';
import { movesOf, moveValue } from './cash.js';
import { paidForViewer, tabPaysOf } from './tabs.js';

export type Section = (user: User, revs: Record<string, number>, data: Record<string, any>) => Promise<void>;
const sections: Section[] = [];
export const addSection = (s: Section) => { sections.push(s); };

export async function buildSnapshot(user: User) {
  const revs: Record<string, number> = {};
  const data: Record<string, any> = { orders: {}, inbox: [], menu: {}, carte: { cats: [], items: [] }, carteRev: 0, floor: { zones: [], tables: [] }, settings: {}, online: null, staff: [], paid: [], moves: [], tabpays: [], shift: null, log: [], events: {} };
  const r = await pool.query(`SELECT key, value, rev FROM entities WHERE (key NOT LIKE 'alert:%' OR updated_at > now() - interval '18 hours') AND key NOT LIKE 'resa:%' AND key NOT LIKE 'event:%' ORDER BY updated_at, key`);
  for (const { key, value, rev } of r.rows) {
    revs[key] = rev;
    const [kind, id] = key.includes(':') ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [key, ''];
    if (kind === 'order') data.orders[id] = value;
    else if (kind === 'alert') data.inbox.push(value);
    else if (kind === 'soldout') data.menu[id] = value;
    else if (kind === 'carte') { data.carte = value; data.carteRev = rev; }
    else if (kind === 'floor') data.floor = value;
    else if (kind === 'settings') data.settings = value;
    else if (kind === 'online') data.online = value;
  }
  for (const s of sections) await s(user, revs, data);
  const st = await pool.query('SELECT id, record, status, rev FROM staff ORDER BY id');
  for (const row of st.rows) { data.staff.push(forViewer(publicRecord(row.record, row.status), user)); revs['staff:' + row.id] = row.rev; }
  // the till and the back-office see tabs, settlements and customers' names
  const tills = user.access.includes('admin') || user.access.includes('caisse');
  const shift = await pool.query('SELECT * FROM shifts ORDER BY id DESC LIMIT 1');
  const sid = shift.rows[0]?.id ?? null;
  if (sid) {
    data.shift = shiftValue(shift.rows[0]); revs.shift = shiftRev(shift.rows[0]);
    const pay = await pool.query('SELECT id, record, status, rev FROM payments WHERE shift_id = $1 ORDER BY paid_at, id', [sid]);
    for (const row of pay.rows) { data.paid.push(paidForViewer({ ...row.record, status: row.status }, tills)); revs['paid:' + row.id] = row.rev; }
    for (const row of await movesOf(pool, sid)) { data.moves.push(moveValue(row)); revs['move:' + row.id] = row.rev; }
    // who settled what on their tab: the till and the back-office only
    if (tills) for (const t of await tabPaysOf(pool, sid)) { data.tabpays.push(t); revs['tabpay:' + t.id] = 1; }
  }
  const log = await pool.query(`SELECT extract(epoch from at)*1000 AS at, who, kind, text, tid FROM activity_log WHERE ${sid ? 'shift_id = $1 OR at > now() - interval \'18 hours\'' : 'at > now() - interval \'18 hours\''} ORDER BY id DESC LIMIT 300`, sid ? [sid] : []);
  // tab settlements say who owes what: the till and the back-office only (settlements carry no table);
  // a bill put on a tab keeps its table line elsewhere, without the name
  data.log = log.rows.reverse().filter(x => tills || !(x.kind === 'tabpay' || (x.kind === 'tab' && !x.tid)))
    .map(x => ({ at: Number(x.at), who: x.who, kind: x.kind, text: !tills && x.kind === 'tab' ? 'Addition mise sur une ardoise' : x.text, ...(x.tid ? { tid: x.tid } : {}) }));
  return { me: user, revs, data };
}

export function snapshotRoutes(app: FastifyInstance): void {
  app.get('/api/state', { preHandler: requireUser }, async req => buildSnapshot(req.user!));
}
