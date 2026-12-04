import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, cs, post, state, ALL_ACCESS, ALL_PERMS } from './helpers.js';

const rec = (o: Record<string, unknown> = {}) => ({ id: 'mnew', user: 'afi.d', name: 'Afi Dossou', role: 'Serveuse', tel: '91 00 00 00', base: 65000, since: '2026-12-01', access: ['tablette'], perms: [], status: 'active', pw: 'bleu-4821', pin: '4821', ...o });

describe('staff accounts', () => {
  let app: FastifyInstance, waiter: string, manager: string;
  beforeEach(async () => {
    await resetDb();
    app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    waiter = await login(app, 'kossi'); manager = await login(app, 'selom');
  });
  afterAll(async () => { await pool.end(); });

  it('the manager creates an account that can sign in; secrets never come back', async () => {
    const r = await post(app, manager, cs({ 'staff:mnew': rec() }, { 'staff:mnew': null }));
    expect(r.statusCode).toBe(200);
    await login(app, 'afi.d', 'bleu-4821');
    const s = await state(app, manager);
    const afi = s.data.staff.find((x: any) => x.id === 'mnew');
    expect(afi).toMatchObject({ name: 'Afi Dossou', short: 'Afi D.', ini: 'AD', access: ['tablette'], status: 'active' });
    const raw = JSON.stringify(s);
    expect(raw).not.toContain('bleu-4821');
    expect(raw).not.toContain('password_hash');
    expect(raw).not.toMatch(/"pin"/);
  });

  it('[RF 4] a waiter cannot create or change accounts', async () => {
    const r = await post(app, waiter, cs({ 'staff:mnew': rec() }, { 'staff:mnew': null }));
    expect(r.statusCode).toBe(403);
  });

  it('a duplicate username is refused', async () => {
    const r = await post(app, manager, cs({ 'staff:mnew': rec({ user: 'kossi' }) }, { 'staff:mnew': null }));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Identifiant déjà utilisé');
  });

  it('[RF 4] suspending an account ends its sessions and blocks sign-in', async () => {
    let s = await state(app, manager);
    const k = s.data.staff.find((x: any) => x.id === 'kossi');
    const r = await post(app, manager, cs({ 'staff:kossi': { ...k, status: 'suspended' } }, { 'staff:kossi': s.revs['staff:kossi'] }));
    expect(r.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/state', headers: { cookie: waiter } })).statusCode).toBe(401);
    const l = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'kossi', password: 'secret123' } });
    expect(l.statusCode).toBe(403);
  });

  it('an account password must have at least 8 characters', async () => {
    const r = await post(app, manager, cs({ 'staff:mnew': rec({ pw: 'bleu12' }) }, { 'staff:mnew': null }));
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Le mot de passe doit contenir au moins 8 caractères');
  });

  it('resetting the password replaces the old one', async () => {
    const s = await state(app, manager);
    const k = s.data.staff.find((x: any) => x.id === 'kossi');
    await post(app, manager, cs({ 'staff:kossi': { ...k, pw: 'nouveau-99', pin: '9999' } }, { 'staff:kossi': s.revs['staff:kossi'] }));
    expect((await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'kossi', password: 'secret123' } })).statusCode).toBe(401);
    await login(app, 'kossi', 'nouveau-99');
  });

  it('accounts cannot be deleted, only suspended', async () => {
    const s = await state(app, manager);
    const r = await post(app, manager, cs({}, { 'staff:kossi': s.revs['staff:kossi'] }, { del: ['staff:kossi'] }));
    expect(r.statusCode).toBe(403);
  });
});
