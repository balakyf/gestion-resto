import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { pool } from '../src/db.js';
import { resetDb, appForTest, mkStaff, login, ALL_ACCESS, ALL_PERMS } from './helpers.js';
import { createManager } from '../src/cli/create-manager.js';

afterAll(async () => { await pool.end(); });

describe('accounts and sessions', () => {
  beforeEach(async () => { await resetDb(); });

  it('login sets a session cookie and /me returns the user without secrets', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const cookie = await login(app, 'kossi');
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ id: 'kossi', short: 'Kossi T.', ini: 'KT', access: ['tablette'] });
    expect(me.body).not.toContain('pw');
    expect(me.body).not.toContain('hash');
  });

  it('with https-only cookies, browsers are told to stay on https (a tablet on http:// could not keep its session)', async () => {
    process.env.COOKIE_SECURE = '1';
    try {
      const app = await appForTest();
      await mkStaff('kossi', ['tablette']);
      const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'kossi', password: 'secret123' } });
      expect(r.statusCode).toBe(200);
      expect(r.cookies.find(c => c.name === 'av_session')?.secure).toBe(true);
      expect(r.headers['strict-transport-security']).toBe('max-age=31536000');
    } finally { delete process.env.COOKIE_SECURE; }
  });

  it('without https-only cookies (local network, development), nothing forces https', async () => {
    const app = await appForTest();
    const r = await app.inject({ method: 'GET', url: '/api/health' });
    expect(r.headers['strict-transport-security']).toBeUndefined();
  });

  it('wrong password is refused with a French message', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'kossi', password: 'nope' } });
    expect(r.statusCode).toBe(401);
    expect(r.json().error).toBe('Identifiant ou mot de passe incorrect');
  });

  it('suspended account cannot sign in', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette'], [], 'secret123', 'suspended');
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', payload: { user: 'kossi', password: 'secret123' } });
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toBe('Compte suspendu, adressez-vous au manager');
  });

  it('/me without a session is 401', async () => {
    const app = await appForTest();
    const r = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(r.statusCode).toBe(401);
  });

  it('logout ends the session', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const cookie = await login(app, 'kossi');
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    const me = await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('create-manager makes an account with every screen and permission', async () => {
    const app = await appForTest();
    await createManager({ user: 'selom', name: 'Sélom Adjo', password: 'motdepasse1' });
    const cookie = await login(app, 'selom', 'motdepasse1');
    const me = (await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie } })).json();
    expect(me.access.sort()).toEqual([...ALL_ACCESS].sort());
    expect(me.perms.sort()).toEqual([...ALL_PERMS].sort());
    expect(me.role).toBe('Gérant');
  });

  it('verify checks credentials and a permission', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    const cookie = await login(app, 'kossi');
    const no = await app.inject({ method: 'POST', url: '/api/auth/verify', headers: { cookie }, payload: { user: 'kossi', password: 'secret123', perm: 'remise' } });
    expect(no.json()).toEqual({ ok: false });
    const yes = await app.inject({ method: 'POST', url: '/api/auth/verify', headers: { cookie }, payload: { user: 'selom', password: 'secret123', perm: 'remise' } });
    expect(yes.json()).toEqual({ ok: true, name: 'Selom T.' });
  });
});

describe('changing one’s own password', () => {
  beforeEach(async () => { await resetDb(); });
  it('needs the current password and at least 6 characters', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const cookie = await login(app, 'kossi');
    const bad = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { old: 'faux', password: 'nouveau1' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe('Le mot de passe actuel est incorrect.');
    const short = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { old: 'secret123', password: 'abc' } });
    expect(short.statusCode).toBe(400);
    const ok = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { old: 'secret123', password: 'nouveau1' } });
    expect(ok.statusCode).toBe(200);
    await login(app, 'kossi', 'nouveau1');
  });

  it('signs out the other devices but keeps this one signed in', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['admin']);
    const here = await login(app, 'kossi'), other = await login(app, 'kossi');
    const ok = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie: here }, payload: { old: 'secret123', password: 'nouveau1' } });
    expect(ok.statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: here } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/auth/me', headers: { cookie: other } })).statusCode).toBe(401);
  });
});

describe('password strength and sign-in throttling (C3)', () => {
  beforeEach(async () => { await resetDb(); });
  const tryLogin = (app: any, user: string, password: string, ip = '10.0.0.1') =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { user, password }, headers: { 'x-forwarded-for': ip } });

  it('after 5 wrong passwords the account is locked for a few minutes, even with the right one', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    for (let i = 0; i < 5; i++) expect((await tryLogin(app, 'kossi', 'wrong' + i)).statusCode).toBe(401);
    const r = await tryLogin(app, 'kossi', 'secret123');
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toBe('Trop d’essais. Réessayez dans quelques minutes.');
  });

  it('a manager password check is locked the same way', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['caisse']);
    await mkStaff('selom', ALL_ACCESS, ALL_PERMS);
    const cookie = await login(app, 'kossi');
    const verify = (password: string) => app.inject({ method: 'POST', url: '/api/auth/verify', headers: { cookie }, payload: { user: 'selom', password, perm: 'remise' } });
    for (let i = 0; i < 5; i++) expect((await verify('nope' + i)).json().ok).toBe(false);
    const r = await verify('secret123');
    expect(r.statusCode).toBe(429);
  });

  it('one address trying many usernames is slowed down, other addresses are not', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    for (let i = 0; i < 30; i++) await tryLogin(app, 'user' + i, 'x', '10.0.0.9');
    expect((await tryLogin(app, 'kossi', 'secret123', '10.0.0.9')).statusCode).toBe(429);
    expect((await tryLogin(app, 'kossi', 'secret123', '10.0.0.10')).statusCode).toBe(200);
  });

  it('guessing the current password on the password-change form is locked too', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const cookie = await login(app, 'kossi');
    const change = (old: string) => app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { old, password: '' } });
    for (let i = 0; i < 5; i++) expect((await change('nope' + i)).statusCode).toBe(400);
    expect((await change('secret123')).statusCode).toBe(429);
  });

  it('a new password must have at least 8 characters', async () => {
    const app = await appForTest();
    await mkStaff('kossi', ['tablette']);
    const cookie = await login(app, 'kossi');
    const r = await app.inject({ method: 'POST', url: '/api/auth/password', headers: { cookie }, payload: { old: 'secret123', password: 'abc1234' } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error).toBe('Le nouveau mot de passe doit contenir au moins 8 caractères.');
  });
});
