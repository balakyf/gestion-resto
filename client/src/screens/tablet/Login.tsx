import { useRef, useState } from 'react';
import { login } from '../../lib/store';
import { useNow } from '../../lib/hooks';
import { dateFr, hm } from '../../lib/format';
import { Btn, ErrorLine, PasswordInput } from '../../ui/ui';
import './tablet.css';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
type Recent = { user: string; ini: string; short: string };
const recentUsers = (): Recent[] => { try { return JSON.parse(localStorage.getItem('av-recent') || '[]'); } catch { return []; } };

/** The tablet's own sign-in: the session stays open until the waiter taps Verrouiller. */
export function TabletLogin() {
  const now = useNow(10000);
  const [lu, setLu] = useState(''), [lp, setLp] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const pass = useRef<HTMLInputElement>(null);
  const recent = recentUsers();
  const go = async () => {
    if (!lu.trim()) return setErr('Saisissez votre identifiant.');
    if (!lp) return setErr('Saisissez votre mot de passe.');
    if (busy) return;
    setBusy(true);
    const r = await login(lu.trim().toLowerCase(), lp);
    if (r.ok) { location.reload(); return; }
    setBusy(false); setErr(r.error); setLp('');
  };
  const key = (e: React.KeyboardEvent) => { if (e.key === 'Enter') void go(); };
  return (
    <div className="tl">
      <section className="tl-hero">
        <div className="tl-brand"><img className="tl-mark logo" src="/logo.jpg" alt="Au Village" /><div><b>Au Village</b><small>Restaurant · Bar · Lounge</small></div></div>
        <div className="tl-time">
          <span className="tl-date">{cap(dateFr(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
          <span className="tl-clock tnum">{hm(now)}</span>
        </div>
        <span className="tl-forgot">Mot de passe oublié ? Adressez-vous au manager.</span>
      </section>
      <section className="tl-form">
        <div className="tl-head"><h1>Connexion</h1><p>Chaque commande est enregistrée à votre nom.</p></div>
        {recent.length > 0 && (
          <div className="tl-recent">
            <span className="tl-label">Récemment sur cette tablette</span>
            <div className="tl-recent-row">
              {recent.slice(0, 4).map(p => (
                <button key={p.user} type="button" className={lu.trim().toLowerCase() === p.user ? 'on' : ''} onClick={() => { setLu(p.user); setErr(''); setTimeout(() => pass.current?.focus(), 0); }}>
                  <span className="avatar">{p.ini}</span><span>{p.short}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="tl-fields">
          <label className="field">Identifiant
            <input className="input lg" value={lu} onChange={e => { setLu(e.target.value); setErr(''); }} onKeyDown={key} placeholder="ex. kossi.a" autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          <label className="field">Mot de passe
            <PasswordInput inputRef={pass} value={lp} onChange={v => { setLp(v); setErr(''); }} onKeyDown={key} placeholder="Votre mot de passe" autoComplete="current-password" />
          </label>
          <ErrorLine>{err}</ErrorLine>
          <Btn variant="primary" size="xl" block onClick={go} disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</Btn>
        </div>
      </section>
    </div>
  );
}
