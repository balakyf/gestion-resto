// The waiter's profile: today's tables and sales, the last 30 days, hours and shifts, and their password.
import { useEffect, useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { api } from '../../lib/api';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { cap, covers, dateFr, fmt, hm, money, plural } from '../../lib/format';
import { Avatar, Btn, Empty, ErrorLine, Field, Icon, PasswordInput, cx } from '../../ui/ui';
import { lock, type TabletScreen } from './Tablet';
import { PushPanel } from './PushSetup';

type Row = { key: string; table: string; zone: string; g: number; at: number; end?: number; live: boolean; bill: boolean; lines: { name: string; qty: number; unit: number; detail: string; status?: string; reason?: string; unavail?: boolean }[] };
const SL: Record<string, string> = { sent: 'Envoyé', prep: 'En préparation', ready: 'Prêt', served: 'Servi', cancelReq: 'Annulation demandée' };

type Tab = 'today' | 'history' | 'hours' | 'account';

function useRemote<T>(url: string, on: boolean): { data: T | null; status: number | null } {
  const [res, setRes] = useState<{ data: T | null; status: number | null }>({ data: null, status: null });
  useEffect(() => {
    if (!on) return;
    let live = true;
    void api('GET', url).then(r => { if (live) setRes({ data: r.status === 200 ? r.data : null, status: r.status }); });
    return () => { live = false; };
  }, [url, on]);
  return res;
}

const dur = (ms: number) => { const m = Math.max(0, Math.round(ms / 60000)); return Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0'); };
const dayOfT = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
function dayName(t: number, now: number, month: 'long' | 'short' = 'short'): string {
  const diff = Math.round((dayOfT(now) - dayOfT(t)) / 86400000);
  if (diff === 0) return 'Aujourd’hui';
  if (diff === 1) return 'Hier';
  if (diff === -1) return 'Demain';
  return cap(dateFr(t, { weekday: 'long', day: 'numeric', month }));
}

export function Profile({ me, since, go }: { me: string; since: number; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow(30000);
  const [tab, setTab] = useState<Tab>('today');
  const p = refs.person(me) || getStore().me!;

  const live: Row[] = Object.keys(st.orders).filter(k => st.orders[k].w === me).map(k => {
    const o = st.orders[k];
    return { key: 'live-' + k, table: k, zone: refs.zoneOfTable(k), g: o.g, at: o.at, live: true, bill: !!o.bill, lines: o.lines.filter(l => l.status !== 'draft') };
  });
  const closed: Row[] = (st.paid || []).filter(b => b.w === me && b.status === 'paid').map(b => ({
    key: 'p-' + b.id, table: b.src, zone: b.zone || '', g: b.g || 0, at: b.at || b.paidAt, end: b.paidAt, live: false, bill: false, lines: b.lines.map(l => ({ ...l, status: 'served' })),
  }));
  const rows = live.concat(closed).sort((a, b) => b.at - a.at);
  const tot = rows.reduce((a, r) => a + rowTotal(r), 0);
  const cov = rows.reduce((a, r) => a + r.g, 0);
  const TABS: [Tab, string, string][] = [['today', 'today', 'Aujourd’hui'], ['history', 'history', 'Historique'], ['hours', 'schedule', 'Horaires'], ['account', 'manage_accounts', 'Compte']];

  return (
    <div className="tab-screen">
      <header className="tab-bar">
        <Btn variant="soft" icon="arrow_back" className="ic-btn-sm" onClick={() => go({ k: 'plan' })} aria-label="Plan"><span className="lbl">Plan</span></Btn>
        <h1 className="pf-title">Mon profil</h1>
        <div className="grow" />
        <Btn variant="outline" icon="lock" className="ic-btn-sm" onClick={lock} aria-label="Verrouiller"><span className="lbl">Verrouiller</span></Btn>
      </header>
      <div className="pf">
        <aside className="pf-side">
          <div className="pf-who">
            <Avatar ini={p.ini} size="lg" />
            <div><b>{p.name}</b><span className="muted">{p.role || 'Serveur'} · {p.user}</span><span className="faint">Connecté depuis {hm(since)}</span></div>
          </div>
          <nav className="pf-tabs">
            {TABS.map(([id, icon, label]) => <button key={id} type="button" className={cx(tab === id && 'on')} onClick={() => setTab(id)}><Icon name={icon} />{label}</button>)}
          </nav>
        </aside>
        <section className="pf-main scroll">
          {tab === 'today' && (
            <>
              <div className="pf-head"><h2>Aujourd’hui</h2><span className="muted">{dateFr(now, { weekday: 'long', day: 'numeric', month: 'long' })}</span></div>
              <div className="stats">
                {([['Tables servies', String(rows.length), ''], ['Couverts', String(cov), ''], ['Ventes', fmt(tot), 'F'], ['Addition moyenne', fmt(rows.length ? tot / rows.length : 0), 'F']] as const).map(([label, value, unit]) => (
                  <div key={label} className="stat"><span className="muted">{label}</span><b className="tnum">{value}{unit && <small> {unit}</small>}</b></div>
                ))}
              </div>
              <RowList title="Tables du service" rows={rows} empty="Vos tables du service et leurs ventes s’afficheront ici." />
            </>
          )}
          {tab === 'history' && <History now={now} />}
          {tab === 'hours' && <Hours now={now} />}
          {tab === 'account' && <><PushPanel /><Account /></>}
        </section>
      </div>
    </div>
  );
}

const rowTotal = (r: Row) => r.lines.reduce((b, l) => b + (l.status === 'cancelled' ? 0 : l.qty * l.unit), 0);

function RowList({ title, rows, empty }: { title: string; rows: Row[]; empty: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const tot = rows.reduce((a, r) => a + rowTotal(r), 0);
  return (
    <div className="card pf-list">
      <div className="card-head"><h3>{title}</h3><span className="muted tnum">{plural(rows.length, 'table', 'tables')} · {money(tot)}</span></div>
      {rows.map(r => {
        const t = rowTotal(r), n = r.lines.reduce((b, l) => b + (l.status === 'cancelled' ? 0 : l.qty), 0), on = open === r.key;
        const pill: [string, string] = r.live ? (r.bill ? ['Addition demandée', 'bill'] : ['En cours', 'ok']) : ['Encaissée', ''];
        return (
          <div key={r.key} className="pf-row-wrap">
            <button type="button" className="pf-row" onClick={() => setOpen(on ? null : r.key)}>
              <span className="mine-id">{r.table}</span>
              <span className="grow"><b>{hm(r.at)}{r.end ? ' – ' + hm(r.end) : ' · en cours'}{r.zone ? ' · ' + r.zone : ''}</b><small className="muted">{[covers(r.g), plural(n, 'article', 'articles')].filter(Boolean).join(' · ')}</small></span>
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
      {!rows.length && <Empty small icon="table_restaurant" title="Aucune table">{empty}</Empty>}
    </div>
  );
}

type HistBill = { src: string; zone: string; g: number; at: number; paidAt: number; total: number; ticket?: number; lines: { name: string; qty: number; unit: number; detail: string }[] };

/** the last 30 days: one entry per day worked, and the tables of the chosen day */
function History({ now }: { now: number }) {
  const { data, status } = useRemote<{ bills: HistBill[] }>('/api/me/history', true);
  const [pick, setPick] = useState<number | null>(null);
  const days = useMemo(() => {
    const m = new Map<number, HistBill[]>();
    for (const b of data?.bills || []) { const d = dayOfT(b.paidAt); m.set(d, [...(m.get(d) || []), b]); }
    return [...m.entries()].sort((a, b) => b[0] - a[0]).map(([date, bills]) => ({ date, bills, total: bills.reduce((a, b) => a + b.total, 0) }));
  }, [data]);
  const sel = days.find(d => d.date === pick) || days[0];
  const head = <div className="pf-head"><h2>Historique</h2><span className="muted">30 derniers jours</span></div>;
  if (status === null) return <>{head}<p className="faint">Chargement…</p></>;
  if (status !== 200) return <>{head}<Empty icon="cloud_off" title="Historique indisponible">Vérifiez la connexion, puis rouvrez cet onglet.</Empty></>;
  if (!days.length) return <>{head}<Empty icon="history" title="Aucune addition encaissée sur 30 jours">Les additions de vos tables s’afficheront ici une fois encaissées.</Empty></>;
  const rows: Row[] = sel.bills.map((b, i) => ({ key: sel.date + '-' + i, table: b.src, zone: b.zone, g: b.g, at: b.at, end: b.paidAt, live: false, bill: false, lines: b.lines.map(l => ({ ...l, status: 'served' })) }));
  return (
    <>
      {head}
      <div className="hist">
        <div className="hist-days card">
          <div className="hist-sum"><span className="muted">Total sur 30 jours</span><b className="tnum">{money(days.reduce((a, d) => a + d.total, 0))}</b><span className="faint">{plural(days.reduce((a, d) => a + d.bills.length, 0), 'table', 'tables')} · {plural(days.length, 'service', 'services')}</span></div>
          {days.map(d => (
            <button key={d.date} type="button" className={cx('hist-day', d === sel && 'on')} onClick={() => setPick(d.date)}>
              <span>{dayName(d.date, now)}</span><small className="tnum">{plural(d.bills.length, 'table', 'tables')} · {money(d.total)}</small>
            </button>
          ))}
        </div>
        <RowList title={dayName(sel.date, now, 'long')} rows={rows} empty="" />
      </div>
    </>
  );
}

type TeamMe = { shifts: { day: string; code?: string; label?: string; start: string; end: string }[]; clock: { day: string; in: number; out: number | null }[]; weekMinutes: number };

/** hours clocked this week and the shifts to come, from the planning kept in the back-office */
function Hours({ now }: { now: number }) {
  const { data, status } = useRemote<TeamMe>('/api/team/me', true);
  const head = <div className="pf-head"><h2>Horaires</h2><span className="muted">Cette semaine</span></div>;
  if (status === null) return <>{head}<p className="faint">Chargement…</p></>;
  if (status !== 200 || !data) return <>{head}<Empty icon="event_note" title="Planning pas encore disponible">{status === 0 ? 'Vérifiez la connexion, puis rouvrez cet onglet.' : 'Vos services et vos heures pointées s’afficheront ici dès que le manager aura rempli le planning.'}</Empty></>;
  const dayT = (d: string) => new Date(d + 'T12:00:00').getTime();
  return (
    <>
      {head}
      <div className="hours">
        <div className="card hours-week">
          <div className="hours-sum"><span className="muted">Heures pointées cette semaine</span><b className="tnum">{dur((data.weekMinutes || 0) * 60000)}</b></div>
          {(data.clock || []).map((c, i) => (
            <div key={i} className="kv hours-row"><span>{dayName(dayT(c.day), now)}</span>
              <span className={cx('muted', !c.out && 'ok-ink')}>{c.out ? 'Pointé ' + hm(c.in) + ' → ' + hm(c.out) : 'Pointé à ' + hm(c.in) + ' · en service'}</span>
              <b className="tnum">{dur((c.out || now) - c.in)}</b></div>
          ))}
          {!(data.clock || []).length && <p className="faint">Aucun pointage cette semaine. Le pointage se fait à la caisse avec votre code PIN.</p>}
        </div>
        <div className="card hours-next">
          <h3>Prochains services</h3>
          {(data.shifts || []).map((s, i) => <div key={i} className="kv"><span>{dayName(dayT(s.day), now, 'long')}</span><b className="tnum">{s.start} – {s.end}{s.label ? ' · ' + s.label : ''}</b></div>)}
          {!(data.shifts || []).length && <p className="faint">Aucun service prévu dans les 7 prochains jours.</p>}
        </div>
      </div>
    </>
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
