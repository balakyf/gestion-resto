// Private event requests (birthday, wedding, company meal…): sent from the website, then handled at the till or in
// the back-office after a phone call. One shared record per request: event:<id>.
import { pool } from './db.js';
import { addRule } from './rules/index.js';
import { addSection } from './snapshot.js';
import { HttpError, has, type Rule } from './rules/types.js';
import { isCustomer } from './publicUser.js';
import { telDigits } from './customers.js';
import { dayOf } from './tablet.js';

export const EVENT_TYPES = ['Anniversaire', 'Dot & mariage', 'Entreprise', 'Baptême & famille'];
export const EVENT_SPACES = ['Paillote', 'Terrasse', 'Esplanade', 'Tout le village'];
export const EVENT_STATUS = ['request', 'confirmed', 'refused'];
export const MIN_GUESTS = 9, MAX_GUESTS = 500;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const bad = (m: string): never => { throw new HttpError(400, m); };

export const eventRule: Rule = {
  prefix: 'event:',
  async check(ctx, key, before, after) {
    if (isCustomer(ctx.user)) {
      if (before !== undefined || !after || after.status !== 'request') throw new HttpError(403, 'Action non autorisée');
    } else if (!has(ctx.user, 'caisse', 'admin')) throw new HttpError(403, 'Action non autorisée pour ce compte');
    if (after === undefined) {
      if (!has(ctx.user, 'admin')) throw new HttpError(403, 'Une demande ne se supprime pas : refusez-la');
      return;
    }
    if (!after || typeof after !== 'object') bad('Demande invalide');
    const name = str(after.name, 40), tel = telDigits(after.tel), notes = str(after.notes, 500), staffNote = str(after.staffNote, 500);
    if (!name) bad('Indiquez le nom du client');
    if (!/^\d{8}$/.test(tel)) bad('Indiquez un numéro de téléphone à 8 chiffres');
    if (!EVENT_TYPES.includes(after.type)) bad('Type d’événement invalide');
    if (!EVENT_SPACES.includes(after.space)) bad('Espace invalide');
    if (typeof after.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(after.day)) bad('Date invalide');
    if (!Number.isInteger(after.guests) || after.guests < MIN_GUESTS || after.guests > MAX_GUESTS) bad('Nombre d’invités invalide');
    if (!EVENT_STATUS.includes(after.status)) bad('Demande invalide');
    const id = key.slice('event:'.length), b = before?.value;
    const done = after.status !== 'request';
    return {
      id, type: after.type, day: after.day, space: after.space, guests: after.guests, name, tel, notes, staffNote, status: after.status,
      by: b ? b.by : ctx.user.short, createdAt: b ? b.createdAt : Date.now(),
      ...(done ? { doneBy: b && b.status === after.status ? b.doneBy : ctx.user.short, doneAt: b && b.status === after.status ? b.doneAt : Date.now() } : {}),
    };
  },
};

addRule(eventRule);
// events from today on, and every request still waiting for a call whatever its day
addSection(async (_user, revs, data) => {
  data.events = {};
  const r = await pool.query(`SELECT key, value, rev FROM entities WHERE key LIKE 'event:%' AND (value->>'day' >= $1 OR value->>'status' = 'request')`, [dayOf(Date.now())]);
  for (const { key, value, rev } of r.rows) { data.events[key.slice(6)] = value; revs[key] = rev; }
});
