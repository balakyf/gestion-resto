import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { pool, type Client } from './db.js';
import { newStaffCode } from './codes.js';
import { isLocked, recordFailure, recordSuccess, TOO_MANY } from './throttle.js';

export const MIN_PASSWORD = 8;

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export type User = { id: string; user: string; name: string; short: string; ini: string; role: string; access: string[]; perms: string[] };
export type StaffRecord = User & { tel?: string; since?: string; base?: number; status?: string; [k: string]: unknown };

export const COOKIE = 'av_session';

export const shortName = (n: string) => { const p = n.trim().split(/\s+/); return p[0] + (p[1] ? ' ' + p[1][0] + '.' : ''); };
export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map(x => x[0]).join('').toUpperCase();

export async function hashSecret(s: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scryptAsync(s, salt, 32);
  return 'scrypt$' + salt.toString('hex') + '$' + h.toString('hex');
}

export async function checkSecret(s: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [, saltHex, hHex] = stored.split('$');
  if (!saltHex || !hHex) return false;
  const h = await scryptAsync(s, Buffer.from(saltHex, 'hex'), 32);
  const want = Buffer.from(hHex, 'hex');
  return want.length === h.length && timingSafeEqual(h, want);
}

/** Strip secrets and normalise a staff record for clients. */
export function publicRecord(rec: Record<string, unknown>, status: string): StaffRecord {
  const { pw, pin, password, ...rest } = rec as Record<string, unknown>;
  const name = String(rest.name || '');
  return { ...(rest as StaffRecord), short: shortName(name), ini: initials(name), status, access: (rest.access as string[]) || [], perms: (rest.perms as string[]) || [] };
}

/** what a screen may see of a colleague: salary and phone stay in the back-office */
export function forViewer(rec: StaffRecord, viewer: User): StaffRecord {
  if (viewer.access.includes('admin')) return rec;
  const { base, tel, ...rest } = rec;
  return rest as StaffRecord;
}

export function toUser(rec: StaffRecord): User {
  return { id: rec.id, user: rec.user, name: rec.name, short: rec.short, ini: rec.ini, role: rec.role, access: rec.access, perms: rec.perms };
}

export async function createStaff(rec: Partial<StaffRecord> & { id: string; user: string; name: string }, password: string, pin?: string, c: Client | typeof pool = pool): Promise<StaffRecord> {
  const status = String(rec.status || 'active');
  const pub = publicRecord({ role: '', access: [], perms: [], ...rec, code: rec.code || await newStaffCode(c) }, status);
  await c.query('INSERT INTO staff(id, username, password_hash, pin_hash, record, status) VALUES ($1,$2,$3,$4,$5,$6)',
    [rec.id, rec.user.trim().toLowerCase(), await hashSecret(password), pin ? await hashSecret(pin) : null, pub, status]);
  return pub;
}

async function findByUsername(user: string) {
  const r = await pool.query('SELECT id, password_hash, record, status FROM staff WHERE username = $1', [String(user || '').trim().toLowerCase()]);
  return r.rows[0] as { id: string; password_hash: string; record: StaffRecord; status: string } | undefined;
}

// compared against when the username is unknown, so a wrong username takes as long as a wrong password
let dummy: Promise<string> | null = null;
async function passwordMatches(row: { password_hash: string } | undefined, password: string): Promise<boolean> {
  const ok = await checkSecret(String(password || ''), row ? row.password_hash : await (dummy ||= hashSecret(randomBytes(16).toString('hex'))));
  return !!row && ok;
}

export class LockedError extends Error {}

/** checks a username and password, counting failures; throws LockedError after too many */
export async function verifyCredentials(user: string, password: string, perm?: string, ip?: string): Promise<User | null> {
  user = String(user || '');
  if (isLocked(user, ip)) throw new LockedError(TOO_MANY);
  const row = await findByUsername(user);
  if (!(await passwordMatches(row, password))) { recordFailure(user, ip); return null; }
  recordSuccess(user);
  if (row!.status !== 'active') return null;
  const u = toUser(publicRecord(row!.record, row!.status));
  if (perm && !u.perms.includes(perm)) return null;
  return u;
}

export async function userFromToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const r = await pool.query(`SELECT s.record, s.status FROM sessions x JOIN staff s ON s.id = x.staff_id WHERE x.token = $1`, [token]);
  const row = r.rows[0];
  if (!row || row.status !== 'active') return null;
  return toUser(publicRecord(row.record, row.status));
}

declare module 'fastify' { interface FastifyRequest { user?: User } }

export async function requireUser(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const u = await userFromToken(req.cookies?.[COOKIE]);
  if (!u) { reply.code(401).send({ error: 'Session expirée, reconnectez-vous' }); return; }
  req.user = u;
}

export function authRoutes(app: FastifyInstance): void {
  app.post('/api/auth/login', async (req, reply) => {
    const { user, password } = (req.body || {}) as { user?: string; password?: string };
    const name = String(user || '');
    if (isLocked(name, req.ip)) return reply.code(429).send({ error: TOO_MANY });
    const row = await findByUsername(name);
    if (!(await passwordMatches(row, String(password || '')))) { recordFailure(name, req.ip); return reply.code(401).send({ error: 'Identifiant ou mot de passe incorrect' }); }
    recordSuccess(name);
    if (!row) return reply.code(401).send({ error: 'Identifiant ou mot de passe incorrect' });
    if (row.status !== 'active') return reply.code(403).send({ error: 'Compte suspendu, adressez-vous au manager' });
    const token = randomBytes(32).toString('hex');
    await pool.query('INSERT INTO sessions(token, staff_id) VALUES ($1,$2)', [token, row.id]);
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: process.env.COOKIE_SECURE === '1', maxAge: 60 * 60 * 24 * 90 });
    return toUser(publicRecord(row.record, row.status));
  });
  app.post('/api/auth/logout', async (req, reply) => {
    const t = req.cookies?.[COOKIE];
    if (t) await pool.query('DELETE FROM sessions WHERE token = $1', [t]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.get('/api/auth/me', { preHandler: requireUser }, async req => req.user);
  app.post('/api/auth/password', { preHandler: requireUser }, async (req, reply) => {
    const { old, password } = (req.body || {}) as { old?: string; password?: string };
    const name = req.user!.user;
    if (isLocked(name, req.ip)) return reply.code(429).send({ error: TOO_MANY });
    const r = await pool.query('SELECT password_hash FROM staff WHERE id = $1', [req.user!.id]);
    if (!(await checkSecret(String(old || ''), r.rows[0]?.password_hash))) { recordFailure(name, req.ip); return reply.code(400).send({ error: 'Le mot de passe actuel est incorrect.' }); }
    recordSuccess(name);
    if (String(password || '').length < MIN_PASSWORD) return reply.code(400).send({ error: 'Le nouveau mot de passe doit contenir au moins ' + MIN_PASSWORD + ' caractères.' });
    await pool.query('UPDATE staff SET password_hash = $2 WHERE id = $1', [req.user!.id, await hashSecret(String(password))]);
    // the other devices signed in with the old password are signed out; this one stays signed in
    await pool.query('DELETE FROM sessions WHERE staff_id = $1 AND token <> $2', [req.user!.id, req.cookies?.[COOKIE] || '']);
    return { ok: true };
  });
  app.post('/api/auth/verify', { preHandler: requireUser }, async (req, reply) => {
    const { user, password, perm } = (req.body || {}) as { user?: string; password?: string; perm?: string };
    let u: User | null;
    try { u = await verifyCredentials(String(user || ''), String(password || ''), perm, req.ip); }
    catch (e) { if (e instanceof LockedError) return reply.code(429).send({ error: TOO_MANY }); throw e; }
    return u ? { ok: true, name: u.short } : { ok: false };
  });
}
