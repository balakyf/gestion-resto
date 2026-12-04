// The waiter's profile: today's tables and sales, and their password.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { api } from '../../lib/api';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { dateFr, fmt, hm, money, plural } from '../../lib/format';
import { Avatar, Btn, Empty, ErrorLine, Field, Icon, PasswordInput, cx } from '../../ui/ui';
import { lock, type TabletScreen } from './Tablet';

type Row = { key: string; table: string; zone: string; g: number; at: number; end?: number; live: boolean; bill: boolean; lines: { name: string; qty: number; unit: number; detail: string; status?: string; reason?: string; unavail?: boolean }[] };
const SL: Record<string, string> = { sent: 'Envoyé', prep: 'En préparation', ready: 'Prêt', served: 'Servi', cancelReq: 'Annulation demandée' };

export function Profile({ me, since, go }: { me: string; since: number; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow(30000);
  const [tab, setTab] = useState<'today' | 'account'>('today');
  const [open, setOpen] = useState<string | null>(null);
  const p = refs.person(me) || getStore().me!;

  const live: Row[] = Object.keys(st.orders).filter(k => st.orders[k].w === me).map(k => {
    const o = st.orders[k];
    return { key: 'live-' + k, table: k, zone: refs.zoneOfTable(k), g: o.g, at: o.at, live: true, bill: !!o.bill, lines: o.lines.filter(l => l.status !== 'draft') };
  });
  const closed: Row[] = (st.paid || []).filter(b => b.w === me && b.status === 'paid').map(b => ({
    key: 'p-' + b.id, table: b.src, zone: b.zone || '', g: b.g || 0, at: b.at || b.paidAt, end: b.paidAt, live: false, bill: false, lines: b.lines.map(l => ({ ...l, status: 'served' })),
  }));
  const rows = live.concat(closed).sort((a, b) => b.at - a.at);
  const lineTotal = (l: Row['lines'][number]) => (l.status === 'cancelled' ? 0 : l.qty * l.unit);
  const tot = rows.reduce((a, r) => a + r.lines.reduce((b, l) => b + lineTotal(l), 0), 0);
  const cov = rows.reduce((a, r) => a + r.g, 0);

  return (
    <div className="tab-screen">
      <header className="tab-bar">
        <Btn variant="soft" icon="arrow_back" onClick={() => go({ k: 'plan' })}>Plan</Btn>
        <h1 className="pf-title">Mon profil</h1>
        <div className="grow" />
        <Btn variant="outline" icon="lock" onClick={lock}>Verrouiller</Btn>
      </header>
      <div className="pf">
        <aside className="pf-side">
          <div className="pf-who">
            <Avatar ini={p.ini} size="lg" />
            <div><b>{p.name}</b><span className="muted">{p.role || 'Serveur'} · {p.user}</span><span className="faint">Connecté depuis {hm(since)}</span></div>
          </div>
          <nav className="pf-tabs">
            <button type="button" className={cx(tab === 'today' && 'on')} onClick={() => setTab('today')}><Icon name="today" />Aujourd’hui</button>
            <button type="button" className={cx(tab === 'account' && 'on')} onClick={() => setTab('account')}><Icon name="manage_accounts" />Compte</button>
          </nav>
        </aside>
        <section className="pf-main scroll">
          {tab === 'today' ? (
            <>
              <div className="pf-head"><h2>Aujourd’hui</h2><span className="muted">{dateFr(now, { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
              <div className="stats">
                {([['Tables servies', String(rows.length), ''], ['Couverts', String(cov), ''], ['Ventes', fmt(tot), 'F'], ['Addition moyenne', fmt(rows.length ? tot / rows.length : 0), 'F']] as const).map(([label, value, unit]) => (
                  <div key={label} className="stat"><span className="muted">{label}</span><b className="tnum">{value}{unit && <small> {unit}</small>}</b></div>
                ))}
              </div>
              <div className="card pf-list">
                <div className="card-head"><h3>Tables du service</h3><span className="muted tnum">{plural(rows.length, 'table', 'tables')} · {money(tot)}</span></div>
                {rows.map(r => {
                  const t = r.lines.reduce((b, l) => b + lineTotal(l), 0), n = r.lines.reduce((b, l) => b + (l.status === 'cancelled' ? 0 : l.qty), 0), on = open === r.key;
                  const pill: [string, string] = r.live ? (r.bill ? ['Addition demandée', 'bill'] : ['En cours', 'ok']) : ['Encaissée', ''];
                  return (
                    <div key={r.key} className="pf-row-wrap">
                      <button type="button" className="pf-row" onClick={() => setOpen(on ? null : r.key)}>
                        <span className="mine-id">{r.table}</span>
                        <span className="grow"><b>{hm(r.at)}{r.end ? ' – ' + hm(r.end) : ' · en cours'}{r.zone ? ' · ' + r.zone : ''}</b><small className="muted">{plural(r.g, 'couvert', 'couverts')} · {plural(n, 'article', 'articles')}</small></span>
                        <span className={cx('pill', pill[1])}>{pill[0]}</span>
                        <b className="tnum pf-amt">{money(t)}</b>
                        <Icon name={on ? 'expand_less' : 'expand_more'} className="faint" />
                      </button>
                      {on && (
                        <div className="pf-lines">
                          {r.lines.map((l, i) => (
                            <div key={i} className="kv"><span className={cx(l.status === 'cancelled' && 'strike')}>{l.qty} × {l.name}{l.detail && <small className="faint"> · {l.detail}</small>}</span>
                              <span className={cx('tnum', l.status === 'cancelled' || l.status === 'cancelReq' ? 'bad-ink' : 'faint')}>{l.status === 'cancelled' ? (l.unavail ? 'Indisponible' : 'Annulé · ' + (l.reason || '')) : r.live ? SL[l.status || ''] || '' : fmt(l.qty * l.unit)}</span></div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                {!rows.length && <Empty small icon="table_restaurant" title="Aucune table aujourd’hui">Vos tables du service et leurs ventes s’afficheront ici.</Empty>}
              </div>
            </>
          ) : <Account />}
        </section>
      </div>
    </div>
  );
}

function Account() {
  const [pw0, setPw0] = useState(''), [pw1, setPw1] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const ok1 = pw1.length >= 8, ok2 = !!pw1 && pw1 === pw2;
  const save = async () => {
    if (!pw0) return setErr('Saisissez votre mot de passe actuel.');
    if (pw1.length < 8) return setErr('Le nouveau mot de passe doit contenir au moins 8 caractères.');
    if (pw1 !== pw2) return setErr('Les deux nouveaux mots de passe ne correspondent pas.');
    if (pw1 === pw0) return setErr('Choisissez un mot de passe différent de l’actuel.');
    setBusy(true);
    const r = await api('POST', '/api/auth/password', { old: pw0, password: pw1 });
    setBusy(false);
    if (r.status !== 200) return setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez.');
    setPw0(''); setPw1(''); setPw2(''); setErr('');
    toast('Mot de passe modifié');
  };
  return (
    <>
      <div className="pf-head"><h2>Compte</h2><span className="muted">Identifiant et mot de passe</span></div>
      <div className="card pf-account">
        <Field label="Mot de passe actuel"><PasswordInput value={pw0} onChange={v => { setPw0(v); setErr(''); }} autoComplete="current-password" /></Field>
        <Field label="Nouveau mot de passe"><PasswordInput value={pw1} onChange={v => { setPw1(v); setErr(''); }} autoComplete="new-password" /></Field>
        <Field label="Confirmer le nouveau mot de passe"><PasswordInput value={pw2} onChange={v => { setPw2(v); setErr(''); }} autoComplete="new-password" /></Field>
        <div className="pw-rules">
          <span className={cx(ok1 && 'ok')}><Icon name={ok1 ? 'check_circle' : 'radio_button_unchecked'} size={18} />8 caractères au moins</span>
          <span className={cx(ok2 && 'ok')}><Icon name={ok2 ? 'check_circle' : 'radio_button_unchecked'} size={18} />Les deux saisies correspondent</span>
        </div>
        <ErrorLine>{err}</ErrorLine>
        <Btn variant="primary" size="lg" onClick={save} disabled={busy}>Changer le mot de passe</Btn>
      </div>
    </>
  );
}
