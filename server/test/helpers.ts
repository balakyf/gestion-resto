import { pool, migrate } from '../src/db.js';
import { resetThrottle } from '../src/throttle.js';
import { resetQrLimits } from '../src/qr.js';

/**
 * Empties this app's tables between tests. `expenses` and `tab_entries` belong to modules that ship in their own
 * updates and are not listed here: a test that writes to them must remove its own rows (see people.test.ts).
 */
export async function resetDb(): Promise<void> {
  await migrate();
  resetThrottle();
  resetQrLimits();
  await pool.query(`TRUNCATE staff, sessions, entities, payments, shifts, activity_log, applied_changesets, stock_articles, stock_moves, stock_transfers, stock_counts, stock_sold, cash_moves, expenses, expense_photos, team_plan, team_clock, team_advances, team_payroll, line_stats, suppliers, purchase_orders, supplier_ledger, deposit_moves, campaigns RESTART IDENTITY CASCADE`);
  await pool.query(`ALTER SEQUENCE po_seq RESTART WITH 1`);
  await pool.query(`UPDATE team_shifts SET label = CASE code WHEN 'M' THEN 'Matin' WHEN 'C' THEN 'Cuisine' ELSE 'Soir' END, start_t = CASE code WHEN 'M' THEN '08:00' WHEN 'C' THEN '15:00' ELSE '17:00' END, end_t = CASE code WHEN 'M' THEN '16:00' WHEN 'C' THEN '23:00' ELSE '01:00' END`);
  await pool.query(`ALTER SEQUENCE stock_tr_seq RESTART WITH 1`);
  await pool.query(`ALTER SEQUENCE stock_inv_seq RESTART WITH 1`);
  await pool.query(`ALTER SEQUENCE ticket_seq RESTART WITH 1`);
  await pool.query(`ALTER SEQUENCE rev_seq RESTART WITH 1`);
  await pool.query(`INSERT INTO entities(key, value, rev, updated_by) VALUES ('carte', $1, 1, 'test')`, [JSON.stringify(TEST_CARTE)]);
}

/** a small menu: line() defaults (poulet, Entier · Attiéké, 7500) and Pils (bar) are valid against it */
export const TEST_CARTE = {
  cats: [{ id: 'grillades', name: 'Grillades', dest: 'cuisine' }, { id: 'bieres', name: 'Bières', dest: 'bar' }, { id: 'plats', name: 'Plats', dest: 'cuisine' }],
  items: [
    { id: 'poulet', cat: 'grillades', name: 'Poulet braisé', price: 4000, groups: [
      { label: 'Portion', req: true, variant: true, choices: [['Demi', 4000], ['Entier', 7500]] },
      { label: 'Accompagnement', req: true, choices: [['Attiéké', 0], ['Alloco', 0]] },
      { label: 'Suppléments', multi: true, choices: [['+ Alloco', 1000], ['+ Œuf', 300]] }] },
    { id: 'pils', cat: 'bieres', name: 'Pils', price: 600, groups: [{ label: 'Taille', req: true, variant: true, choices: [['Grand 65 cl', 1000], ['Moyen 50 cl', 800], ['Petit 33 cl', 600]] }] },
    { id: 'riz', cat: 'plats', name: 'Riz gras', price: 3000, groups: [] },
  ],
};

import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { createStaff } from '../src/auth.js';

export async function appForTest(): Promise<FastifyInstance> {
  const app = await buildApp();
  await app.ready();
  return app;
}

export const ALL_ACCESS = ['tablette', 'cuisine', 'bar', 'caisse', 'admin'];
export const ALL_PERMS = ['remise', 'annul', 'modif', 'tiroir', 'rapports', 'stockAdj'];

export async function mkStaff(id: string, access: string[], perms: string[] = [], password = 'secret123', status = 'active') {
  return createStaff({ id, user: id, name: id[0].toUpperCase() + id.slice(1) + ' Test', role: 'Test', access, perms, status }, password, '1234');
}

export async function login(app: FastifyInstance, user: string, password = 'secret123'): Promise<string> {
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user, password } });
  if (r.statusCode !== 200) throw new Error('login failed ' + r.statusCode + ' ' + r.body);
  const c = r.cookies.find(c => c.name === 'av_session');
  return 'av_session=' + c!.value;
}

let csN = 0;
export function cs(set: Record<string, unknown> = {}, base: Record<string, number | null> = {}, extra: Record<string, unknown> = {}) {
  csN += 1;
  return { id: 'cs-' + Date.now() + '-' + csN, base, set, del: [], events: [], ...extra };
}

export async function post(app: FastifyInstance, cookie: string, body: unknown) {
  return app.inject({ method: 'POST', url: '/api/changes', headers: { cookie }, payload: body as object });
}

export async function state(app: FastifyInstance, cookie: string) {
  const r = await app.inject({ method: 'GET', url: '/api/state', headers: { cookie } });
  if (r.statusCode !== 200) throw new Error('state ' + r.statusCode + ' ' + r.body);
  return r.json();
}

export const line = (o: Partial<Record<string, unknown>> = {}) => ({ uid: 'u' + Math.random().toString(36).slice(2, 8), id: 'poulet', name: 'Poulet braisé', qty: 1, status: 'sent', detail: 'Entier · Attiéké', unit: 7500, note: '', dest: 'cuisine', round: 'r1', sentAt: Date.now(), ...o });
export const order = (lines: unknown[], o: Partial<Record<string, unknown>> = {}) => ({ w: 'kossi', g: 2, at: Date.now(), ready: false, bill: null, lines, ...o });
