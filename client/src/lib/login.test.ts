// Signing in checks that the browser kept the session: a tablet that opened the site with http:// drops the
// https-only cookie, and used to fall back to the sign-in screen without a word.
import { afterEach, describe, expect, it } from 'vitest';
import { login } from './store';

function fakeServer(meStatus: number) {
  (globalThis as any).fetch = async (u: string) => ({
    status: u === '/api/auth/login' ? 200 : meStatus,
    json: async () => (u === '/api/auth/login' ? { id: 'w1' } : meStatus === 200 ? { id: 'w1' } : { error: 'Session expirée, reconnectez-vous' }),
  });
}
function fakeLocation(protocol: string) {
  const loc: { protocol: string; host: string; pathname: string; search: string; went: string; replace: (u: string) => void } =
    { protocol, host: 'restaurant-auvillage.com', pathname: '/tablette', search: '', went: '', replace: u => { loc.went = u; } };
  (globalThis as any).location = loc;
  return loc;
}

describe('sign-in', () => {
  afterEach(() => { delete (globalThis as any).location; });

  it('succeeds when the session is kept', async () => {
    fakeServer(200); fakeLocation('https:');
    expect(await login('kossi.a', 'secret123')).toEqual({ ok: true });
  });

  it('on http://, a session the browser did not keep sends the page to https:// and says why', async () => {
    fakeServer(401); const loc = fakeLocation('http:');
    const r = await login('kossi.a', 'secret123');
    expect(r.ok).toBe(false);
    expect(loc.went).toBe('https://restaurant-auvillage.com/tablette');
    expect(!r.ok && r.error).toMatch(/https/);
  });

  it('on https://, a session the browser did not keep shows a clear message instead of the empty form', async () => {
    fakeServer(401); const loc = fakeLocation('https:');
    const r = await login('kossi.a', 'secret123');
    expect(r).toEqual({ ok: false, error: 'Le navigateur n’a pas gardé la connexion : autorisez les cookies pour ce site, puis réessayez.' });
    expect(loc.went).toBe('');
  });

  it('a wrong password still shows the server’s message', async () => {
    (globalThis as any).fetch = async () => ({ status: 401, json: async () => ({ error: 'Identifiant ou mot de passe incorrect' }) });
    fakeLocation('https:');
    expect(await login('kossi.a', 'nope')).toEqual({ ok: false, error: 'Identifiant ou mot de passe incorrect' });
  });
});
