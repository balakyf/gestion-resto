// The public website's forms: a table booking and a private event request. No account. Each one is saved as a
// request (resa:<id> or event:<id>, status `request`) that rings the till; the cashier calls the customer back,
// then confirms or refuses it. The pause switch and the delivery hours do not stop these forms; the booking days
// are the delivery days (settings.online.days).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomBytes } from 'node:crypto';
import { pool } from './db.js';
import { requireUser } from './auth.js';
import { applyChangeset } from './changes.js';
import { HttpError, has } from './rules/types.js';
import { telDigits } from './customers.js';
import { bad, tooMany } from './qr.js';
import { onlineState } from './online.js';
import { CUSTOMER } from './publicUser.js';
import { EVENT_SPACES, EVENT_TYPES, MAX_GUESTS, MIN_GUESTS } from './events.js';

export const BOOK_TIMES = ['12:00', '12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];
export const BOOK_ZONES = ['Sans préférence', 'Esplanade', 'Terrasse', 'Paillote'];
export const MAX_PEOPLE = 8, BOOK_AHEAD = 60, EVENT_AHEAD = 365;
/** requests waiting for a call, all phones together: a flood can never bury the till */
export const MAX_REQUESTS = 30;
const PER_PHONE = 3;

const lomeDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lome', year: 'numeric', month: '2-digit', day: '2-digit' });
const lomeTime = new Intl.DateTimeFormat('en-US', { timeZone: 'Africa/Lome', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** AAAA-MM-JJ in Lomé */
export const lomeDay = (now: Date): string => lomeDate.format(now);
const lomeMinute = (now: Date): number => { const [h, m] = lomeTime.format(now).split(':').map(Number); return h * 60 + m; };
const DAY = 86400000;
const dayMs = (day: string) => Date.parse(day + 'T00:00:00Z');
/** the day `n` days after `day` (AAAA-MM-JJ) */
const addDays = (day: string, n: number) => new Date(dayMs(day) + n * DAY).toISOString().slice(0, 10);
const realDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T12:00:00Z').toISOString().slice(0, 10) === v;
const weekday = (day: string) => new Date(day + 'T12:00:00Z').getUTCDay();
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

async function waiting(tel?: string): Promise<number> {
  const r = await pool.query(
    `SELECT count(*)::int AS n FROM entities WHERE (key LIKE 'resa:%' OR key LIKE 'event:%') AND value->>'status' = 'request'${tel ? ` AND value->>'tel' = $1` : ''}`,
    tel ? [tel] : []);
  return r.rows[0].n;
}

/** checks shared by both forms, after the fields: the limits, then the record saved as the customer */
async function save(key: string, record: Record<string, unknown>, tel: string, event: string): Promise<void> {
  if (await waiting() >= MAX_REQUESTS) bad('Trop de demandes en attente pour le moment. Appelez-nous.', 429);
  if (await waiting(tel) >= PER_PHONE) bad('Vos demandes précédentes attendent notre appel. Nous vous appelons très vite.', 429);
  await applyChangeset(CUSTOMER, { id: 'site-' + key, base: { [key]: null }, set: { [key]: record }, del: [], events: [{ kind: key.slice(0, key.indexOf(':')), text: event }] });
}

const newId = () => 's' + randomBytes(12).toString('base64url');
const person = (b: any) => {
  const name = text(b.name, 40), tel = telDigits(b.tel);
  if (!name) bad('Indiquez votre nom.');
  if (!/^\d{8}$/.test(tel)) bad('Indiquez un numéro de téléphone à 8 chiffres.');
  return { name, tel };
};

export async function siteBooking(body: unknown, ip: string, now: Date): Promise<{ id: string }> {
  const b: any = body && typeof body === 'object' ? body : {};
  if (tooMany('site:' + ip, 10, 10 * 60000)) bad('Trop de demandes. Réessayez dans quelques minutes.', 429);
  const today = lomeDay(now), { hours } = await onlineState(now);
  if (!realDay(b.day) || b.day < today || b.day > addDays(today, BOOK_AHEAD)) bad('Choisissez une date dans les deux mois qui viennent.');
  if (!hours.days.includes(weekday(b.day))) bad('Nous sommes fermés ce jour-là. Choisissez une autre date.');
  if (!BOOK_TIMES.includes(b.at)) bad('Choisissez une heure dans la liste.');
  if (b.day === today && toMin(b.at) <= lomeMinute(now)) bad('Cette heure est passée. Choisissez une heure plus tard.');
  if (!Number.isInteger(b.n) || b.n < 1) bad('Indiquez le nombre de personnes.');
  if (b.n > MAX_PEOPLE) bad('Plus de 8 personnes ? Faites une demande d’événement.');
  if (!BOOK_ZONES.includes(b.zone)) bad('Choisissez un espace dans la liste.');
  const { name, tel } = person(b);
  const id = newId();
  await save('resa:' + id, { day: b.day, at: b.at, name, tel, n: b.n, table: '', zone: b.zone, note: '', status: 'request', web: true }, tel,
    'Réservation en ligne reçue · ' + name + ' · ' + b.n + ' pers. · ' + b.day + ' ' + b.at);
  return { id };
}

export async function siteEvent(body: unknown, ip: string, now: Date): Promise<{ id: string }> {
  const b: any = body && typeof body === 'object' ? body : {};
  if (tooMany('site:' + ip, 10, 10 * 60000)) bad('Trop de demandes. Réessayez dans quelques minutes.', 429);
  const today = lomeDay(now);
  if (!EVENT_TYPES.includes(b.type)) bad('Choisissez le type d’événement.');
  if (!realDay(b.day) || b.day <= today || b.day > addDays(today, EVENT_AHEAD)) bad('Choisissez une date à partir de demain, dans l’année qui vient.');
  if (!EVENT_SPACES.includes(b.space)) bad('Choisissez un espace dans la liste.');
  if (!Number.isInteger(b.guests) || b.guests < MIN_GUESTS || b.guests > MAX_GUESTS) bad('Indiquez entre ' + MIN_GUESTS + ' et ' + MAX_GUESTS + ' invités.');
  const { name, tel } = person(b);
  const id = newId();
  await save('event:' + id, { type: b.type, day: b.day, space: b.space, guests: b.guests, name, tel, notes: text(b.notes, 500), staffNote: '', status: 'request' }, tel,
    'Demande d’événement reçue · ' + b.type + ' · ' + name + ' · ' + b.guests + ' invités · ' + b.day);
  return { id };
}

/** bookings and events of the last `days` days (yesterday back), newest first: the back-office's « Passées » tab */
export async function sitePast(days: number, now: Date): Promise<{ resa: unknown[]; events: unknown[] }> {
  const today = lomeDay(now), from = addDays(today, -Math.max(1, Math.min(366, Math.floor(days) || 90)));
  const q = (prefix: string) => pool.query(
    `SELECT value FROM entities WHERE key LIKE $1 AND value->>'day' >= $2 AND value->>'day' < $3 ORDER BY value->>'day' DESC, value->>'at' DESC NULLS LAST LIMIT 2000`,
    [prefix + '%', from, today]);
  const [r, e] = await Promise.all([q('resa:'), q('event:')]);
  return { resa: r.rows.map(x => x.value), events: e.rows.map(x => x.value) };
}

export function siteRoutes(app: FastifyInstance, opts: { now?: () => Date } = {}): void {
  const now = opts.now || (() => new Date());
  const send = (fn: (req: FastifyRequest) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
    try { return await fn(req); } catch (e) {
      if (e instanceof HttpError) return reply.code(e.status).send({ error: e.message });
      throw e;
    }
  };
  app.post('/api/site/booking', send(req => siteBooking(req.body, req.ip, now())));
  app.post('/api/site/event', send(req => siteEvent(req.body, req.ip, now())));
  app.get('/api/site/past', { preHandler: requireUser }, async (req, reply) => {
    if (!has(req.user!, 'admin')) return reply.code(403).send({ error: 'Action non autorisée pour ce compte' });
    return sitePast(Number((req.query as any)?.days) || 90, now());
  });
}
