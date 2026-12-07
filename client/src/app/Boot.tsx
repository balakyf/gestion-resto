// Sign-in gate, server snapshot, then the screen. Also exposes the store to the end-to-end tests.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { getStore, login, startStore } from '../lib/store';
import { refsOf } from '../lib/refs';
import { toast } from '../lib/toast';
import { useOnline } from '../lib/hooks';
import type { Snapshot, User } from '../lib/types';
import { Btn, OfflineBanner, PasswordInput, Toaster } from '../ui/ui';

export type ScreenId = 'tablette' | 'cuisine' | 'caisse' | 'manager' | 'stock';

const NEED: Record<ScreenId, (station: string) => string> = { tablette: () => 'tablette', cuisine: s => s, caisse: () => 'caisse', manager: () => 'admin', stock: () => 'stock' };
const LABEL: Record<ScreenId, (station: string) => string> = {
  tablette: () => 'la tablette serveur', cuisine: s => (s === 'bar' ? 'l’écran bar' : 'l’écran cuisine'), caisse: () => 'la caisse', manager: () => 'le back-office', stock: () => 'l’écran stock',
};
/** « à la caisse », « au back-office » */
const toLabel = (l: string) => (l.startsWith('le ') ? 'au ' + l.slice(3) : 'à ' + l);
const TITLE: Record<ScreenId, (station: string) => string> = {
  tablette: () => 'Tablette', cuisine: s => (s === 'bar' ? 'Bar' : 'Cuisine'), caisse: () => 'Caisse', manager: () => 'Back-office', stock: () => 'Stock',
};

type Phase = { k: 'loading' } | { k: 'login'; msg?: string } | { k: 'denied'; user: User } | { k: 'down' } | { k: 'ready' };

function expose() {
  // the end-to-end tests and support read the live state through these
  const w = window as any;
  w.AVBus = {
    read: () => getStore().state, update: (fn: any, o?: any) => getStore().update(fn, o), me: () => getStore().me,
    pending: () => getStore().pending(), refetch: () => getStore().refetch(), online: () => getStore().online,
  };
  Object.defineProperty(w, 'AV', { configurable: true, get: () => refsOf(getStore().state) });
}

export function Boot({ screen, station, children }: { screen: ScreenId; station: string; children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  useEffect(() => { document.title = 'Au Village · ' + TITLE[screen](station); }, [screen, station]);

  const start = useCallback(async () => {
    setPhase({ k: 'loading' });
    const r = await api('GET', '/api/state');
    if (r.status === 401) {
      // the tablet has its own sign-in screen; it starts with an empty service until someone signs in
      if (screen === 'tablette') { startStore(null, toast); expose(); setPhase({ k: 'ready' }); return; }
      setPhase({ k: 'login' }); return;
    }
    if (r.status !== 200 || !r.data || !r.data.me) { setPhase({ k: 'down' }); return; }
    const snap = r.data as Snapshot;
    // the back-office reaches the stock screen too
    const allowed = snap.me.access.includes(NEED[screen](station)) || (screen === 'stock' && snap.me.access.includes('admin'));
    if (!allowed) { setPhase({ k: 'denied', user: snap.me }); return; }
    startStore(snap, toast); expose(); setPhase({ k: 'ready' });
  }, [screen, station]);

  useEffect(() => { void start(); }, [start]);

  if (phase.k === 'loading') return <div className="loading"><div className="spinner" /></div>;
  if (phase.k === 'login') return <GateLogin label={LABEL[screen](station)} msg={phase.msg} onDone={start} />;
  if (phase.k === 'denied') return (
    <Gate>
      <div className="sub">{phase.user.name} n’a pas accès {toLabel(LABEL[screen](station))}.</div>
      <div id="av-login-err">Accès non autorisé à cet écran</div>
      <Btn variant="primary" size="lg" id="av-login-go" onClick={async () => { await api('POST', '/api/auth/logout'); setPhase({ k: 'login' }); }}>Changer de compte</Btn>
      <a className="hint" href="/equipe">Choisir un autre écran</a>
    </Gate>
  );
  if (phase.k === 'down') return (
    <Gate>
      <div className="sub">Le serveur ne répond pas.</div>
      <div id="av-login-err">Vérifiez le Wi-Fi et Internet, puis réessayez.</div>
      <Btn variant="primary" size="lg" id="av-login-go" icon="refresh" onClick={start}>Réessayer</Btn>
    </Gate>
  );
  return <Live>{children}</Live>;
}

function Live({ children }: { children: ReactNode }) {
  const online = useOnline();
  return <>{children}<OfflineBanner online={online || getStore().anon} /><Toaster /></>;
}

function Gate({ children }: { children: ReactNode }) {
  return (
    <div className="gate" id="av-login">
      <div className="gate-card">
        <div className="brand"><img className="brand-mark logo" src="/logo.jpg" alt="Au Village" />Au Village</div>
        {children}
      </div>
    </div>
  );
}

function GateLogin({ label, msg, onDone }: { label: string; msg?: string; onDone: () => void }) {
  const [user, setUser] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(msg || ''), [busy, setBusy] = useState(false);
  const pass = useRef<HTMLInputElement>(null);
  const go = async () => {
    if (busy) return;
    setErr(''); setBusy(true);
    const r = await login(user.trim().toLowerCase(), pw);
    setBusy(false);
    if (r.ok) { onDone(); return; }
    setErr(r.error); setPw('');
  };
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void go(); };
  return (
    <Gate>
      <div className="sub">Connexion {toLabel(label)}</div>
      <label className="field">Identifiant
        <input id="av-login-user" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus value={user}
          placeholder="Votre identifiant" onChange={e => { setUser(e.target.value); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') pass.current?.focus(); }} />
      </label>
      <label className="field">Mot de passe
        <PasswordInput id="av-login-pass" inputRef={pass} value={pw} onChange={v => { setPw(v); setErr(''); }} autoComplete="current-password" placeholder="Votre mot de passe" onKeyDown={enter} />
      </label>
      <div id="av-login-err" role="alert">{err}</div>
      <Btn variant="primary" size="lg" id="av-login-go" onClick={go} disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</Btn>
      <div className="hint">Mot de passe oublié ? Adressez-vous au manager.</div>
    </Gate>
  );
}
