// Équipe: accounts, weekly planning, the day's clock-ins, the monthly payroll and waiter performance.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { cap, dateFr, fmt, hm, money, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { addDays, addMonths, dayDate, dayShort, mondayOf, monthName, postApi, today, useApi, useRid } from '../../lib/people';
import { Btn, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { Staff } from './Staff';
import '../stock/stock.css';
import './people.css';

export type TeamTab = 'team' | 'plan' | 'clock' | 'pay' | 'perf';
const TABS: [TeamTab, string, string][] = [['team', 'badge', 'Équipe & comptes'], ['plan', 'calendar_month', 'Planning'], ['clock', 'schedule', 'Pointages'], ['pay', 'payments', 'Paie'], ['perf', 'leaderboard', 'Performance serveurs']];

export function Team() {
  const [tab, setTab] = useState<TeamTab>(() => { const t = new URLSearchParams(location.search).get('tab') as TeamTab | null; return t && TABS.some(x => x[0] === t) ? t : 'team'; });
  const go = (t: TeamTab) => {
    setTab(t);
    const u = new URL(location.href);
    if (t === 'team') u.searchParams.delete('tab'); else u.searchParams.set('tab', t);
    history.replaceState(null, '', u);
  };
  return (
    <div className="ppl">
      <div className="seg ppl-tabs" role="tablist">
        {TABS.map(([id, icon, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={cx(tab === id && 'on')} onClick={() => go(id)}><Icon name={icon} fill={tab === id} />{label}</button>
        ))}
      </div>
      {tab === 'team' && <Staff />}
      {tab === 'plan' && <Planning />}
      {tab === 'clock' && <Clock />}
      {tab === 'pay' && <Pay />}
      {tab === 'perf' && <Perf />}
    </div>
  );
}

function Loading({ error }: { error: string }) {
  return error ? <div className="card"><Empty icon="cloud_off" title="Données indisponibles">{error}</Empty></div> : <div className="stk-loading"><div className="spinner" /></div>;
}

// ---------- planning ----------
type ShiftDef = { code: string; label: string; start: string; end: string };
type PlanData = { week: string; days: string[]; today: string; shifts: ShiftDef[]; plan: Record<string, string[]> };
const SHIFT_TONE: Record<string, string> = { M: 'bar', C: 'cui', S: 'ink' };
const short = (t: string) => t.replace(':00', 'h').replace(':', 'h');

function Planning() {
  const refs = useRefs();
  const [week, setWeek] = useState(() => mondayOf(today()));
  const { data, error, reload } = useApi<PlanData>('/api/team/plan?week=' + week);
  // a tapped cell shows its new service until the server has it: one write at a time per cell, the last tap wins
  const [local, setLocal] = useState<Record<string, string>>({});
  const pending = useRef(new Map<string, string>());
  // fresh data from the server replaces every cell that is not being saved (another manager's change shows)
  useEffect(() => { setLocal(l => Object.fromEntries(Object.entries(l).filter(([k]) => pending.current.has(k)))); }, [data]);
  const [sheet, setSheet] = useState<'shifts' | 'copy' | null>(null);
  const team = refs.team.filter(p => p.status !== 'suspended').sort((a, b) => a.role.localeCompare(b.role, 'fr') || a.name.localeCompare(b.name, 'fr'));
  if (!data || data.week !== week) return <><WeekNav week={week} setWeek={setWeek} /><Loading error={error} /></>;
  const order = data.shifts.map(s => s.code).concat(['']);
  const codeOf = (id: string, i: number) => local[id + '|' + data.days[i]] ?? (data.plan[id]?.[i] || '');
  const cycle = async (id: string, i: number) => {
    const day = data.days[i], k = id + '|' + day, cur = codeOf(id, i), next = order[(order.indexOf(cur) + 1) % order.length];
    setLocal(l => ({ ...l, [k]: next }));
    const busy = pending.current.has(k);
    pending.current.set(k, next);
    if (busy) return; // the write under way sends this one when it ends
    for (;;) {
      const want = pending.current.get(k)!;
      const r = await postApi('/api/team/plan', { staff: id, day, code: want });
      if (!r.ok) { toast(r.error, true); break; }
      if (pending.current.get(k) === want) break;
    }
    pending.current.delete(k);
    reload();
  };
  const count = (i: number) => team.filter(p => codeOf(p.id, i)).length;
  return (
    <>
      <div className="ppl-bar">
        <WeekNav week={week} setWeek={w => { setWeek(w); setLocal(l => Object.fromEntries(Object.entries(l).filter(([k]) => pending.current.has(k)))); }} />
        <div className="grow" />
        <Btn variant="outline" size="md" icon="schedule" onClick={() => setSheet('shifts')}>Horaires des services</Btn>
        <Btn variant="outline" size="md" icon="content_copy" onClick={() => setSheet('copy')}>Recopier la semaine précédente</Btn>
      </div>
      <div className="card stk-table">
        <div className="pl-row th">
          <span className="faint small">Touchez une case pour changer le service</span>
          {data.days.map((d, i) => (
            <span key={d} className={cx('pl-day', d === data.today && 'on')}>{cap(dayDate(d).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' }))}<i>{count(i)} en service</i></span>
          ))}
        </div>
        {team.map(p => (
          <div key={p.id} className="pl-row">
            <span className="stk-name"><b className="ellipsis">{p.name}</b><span className="faint small">{p.role}</span></span>
            {data.days.map((d, i) => {
              const c = codeOf(p.id, i), s = data.shifts.find(x => x.code === c);
              return (
                <button key={d} type="button" className={cx('pl-cell', s ? 'tone-' + (SHIFT_TONE[c] || 'ink') : 'off', d === data.today && 'today')} onClick={() => void cycle(p.id, i)} title={s ? s.label + ' ' + s.start + '–' + s.end : 'Repos'}>
                  {s ? <><b>{s.label}</b><span>{short(s.start)}–{short(s.end)}</span></> : 'Repos'}
                </button>
              );
            })}
          </div>
        ))}
        {!team.length && <Empty icon="badge" title="Aucun membre actif">Créez d’abord les comptes dans « Équipe & comptes ».</Empty>}
      </div>
      <p className="faint small">Les jours prévus servent au calcul de la paie et au contrôle des retards au pointage. Un service qui finit après minuit compte pour le jour où il commence.</p>
      {sheet === 'shifts' && <ShiftsSheet shifts={data.shifts} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet === 'copy' && (
        <Sheet title="Recopier la semaine précédente" width="narrow" onClose={() => setSheet(null)}
          foot={<><Btn variant="soft" size="lg" onClick={() => setSheet(null)}>Annuler</Btn><Btn variant="primary" size="lg" onClick={async () => {
            const r = await postApi('/api/team/plan/copy', { week });
            if (!r.ok) return toast(r.error, true);
            toast('Planning recopié sur la semaine du ' + dayShort(week)); setSheet(null); setLocal({}); reload();
          }}>Recopier</Btn></>}>
          <p className="muted">Le planning de la semaine du {dayShort(addDays(week, -7))} remplace celui de la semaine du {dayShort(week)}.</p>
        </Sheet>
      )}
    </>
  );
}

function WeekNav({ week, setWeek }: { week: string; setWeek: (w: string) => void }) {
  const cur = mondayOf(today());
  return (
    <div className="ppl-nav">
      <button type="button" className="icon-btn" aria-label="Semaine précédente" onClick={() => setWeek(addDays(week, -7))}><Icon name="chevron_left" /></button>
      <b>Semaine du {dateFr(dayDate(week), { day: 'numeric', month: 'long' })}</b>
      <button type="button" className="icon-btn" aria-label="Semaine suivante" onClick={() => setWeek(addDays(week, 7))}><Icon name="chevron_right" /></button>
      {week !== cur && <Btn variant="ghost" size="sm" onClick={() => setWeek(cur)}>Cette semaine</Btn>}
    </div>
  );
}

function ShiftsSheet({ shifts, onClose, onDone }: { shifts: ShiftDef[]; onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState(shifts.map(s => ({ ...s })));
  const [err, setErr] = useState('');
  const save = async () => {
    for (const s of rows) {
      const was = shifts.find(x => x.code === s.code)!;
      if (was.label === s.label && was.start === s.start && was.end === s.end) continue;
      const r = await postApi('/api/team/shifts', s);
      if (!r.ok) return setErr(r.error);
    }
    toast('Horaires enregistrés'); onDone();
  };
  return (
    <Sheet title="Horaires des services" sub="Utilisés par le planning, la paie et le contrôle des retards" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      {rows.map((s, i) => (
        <div key={s.code} className="ppl-3">
          <Field label="Service"><TextInput value={s.label} onChange={e => setRows(r => r.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></Field>
          <Field label="Début"><TextInput type="time" value={s.start} onChange={e => setRows(r => r.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} /></Field>
          <Field label="Fin"><TextInput type="time" value={s.end} onChange={e => setRows(r => r.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} /></Field>
        </div>
      ))}
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

// ---------- clock ----------
type ClockEntry = { id: string; in: number; out: number | null; edited: string | null };
type ClockRow = { staff: string; name: string; role: string; code: string | null; start: string | null; end: string | null; plannedAt: number | null; entries: ClockEntry[] };
type ClockData = { day: string; today: string; rows: ClockRow[] };

export function clockStatus(r: ClockRow, now: number): [string, string] {
  const first = r.entries[0];
  if (!r.code) return first ? ['Hors planning', 'gray'] : ['Repos', 'gray'];
  if (!first) return r.plannedAt && now > r.plannedAt + 5 * 60000 ? ['Absent · non justifié', 'bad'] : ['Pas encore arrivé', 'gray'];
  const late = r.plannedAt ? Math.round((first.in - r.plannedAt) / 60000) : 0;
  return late > 5 ? ['Retard ' + late + ' min', 'warn'] : ['À l’heure', 'ok'];
}

function Clock() {
  const now = useNow(30000);
  const refs = useRefs();
  const [day, setDay] = useState(today);
  const { data, error, reload } = useApi<ClockData>('/api/team/clock?day=' + day);
  const [edit, setEdit] = useState<{ staff: string; entry: ClockEntry | null } | null>(null);
  const nav = (
    <div className="ppl-nav">
      <button type="button" className="icon-btn" aria-label="Jour précédent" onClick={() => setDay(addDays(day, -1))}><Icon name="chevron_left" /></button>
      <b>{cap(dateFr(dayDate(day), { weekday: 'long', day: 'numeric', month: 'long' }))}</b>
      <button type="button" className="icon-btn" aria-label="Jour suivant" onClick={() => setDay(addDays(day, 1))}><Icon name="chevron_right" /></button>
      {day !== today() && <Btn variant="ghost" size="sm" onClick={() => setDay(today())}>Aujourd’hui</Btn>}
    </div>
  );
  if (!data || data.day !== day) return <>{nav}<Loading error={error} /></>;
  const st = data.rows.map(r => clockStatus(r, now));
  const n = (tone: string) => st.filter(s => s[1] === tone).length;
  return (
    <>
      <div className="ppl-bar">
        {nav}
        <div className="grow" />
        <span className="row-gap small">
          <span className="pill ok">{n('ok')} à l’heure</span>
          {n('warn') > 0 && <span className="pill warn">{n('warn')} en retard</span>}
          {n('bad') > 0 && <span className="pill bad">{n('bad')} absent{n('bad') > 1 ? 's' : ''}</span>}
        </span>
        <Btn variant="outline" size="md" icon="more_time" onClick={() => setEdit({ staff: '', entry: null })}>Ajouter un pointage</Btn>
      </div>
      <div className="card stk-table">
        <div className="stk-row th ck"><span>Employé</span><span>Poste</span><span>Prévu</span><span>Arrivée</span><span>Départ</span><span>Statut</span><span /></div>
        {data.rows.map((r, i) => {
          const e = r.entries;
          return (
            <div key={r.staff} className="stk-row ck">
              <span className="stk-name"><b className="ellipsis">{r.name}</b></span>
              <span className="muted">{r.role}</span>
              <span className="tnum muted">{r.start ? r.start + '–' + r.end : '—'}</span>
              <span className="tnum">{e.length ? e.map(x => hm(x.in)).join(' · ') : '—'}</span>
              <span className="tnum muted">{e.length ? e.map(x => (x.out ? hm(x.out) : 'en service')).join(' · ') : '—'}</span>
              <span><span className={cx('pill', st[i][1])}>{st[i][0]}</span>{e.some(x => x.edited) && <span className="faint small" title="Corrigé par le manager"> · corrigé</span>}</span>
              <span className="num">
                {e.map(x => <Btn key={x.id} variant="ghost" size="sm" icon="edit" onClick={() => setEdit({ staff: r.staff, entry: x })}>{e.length > 1 ? hm(x.in) : 'Corriger'}</Btn>)}
                {!e.length && <Btn variant="ghost" size="sm" icon="add" onClick={() => setEdit({ staff: r.staff, entry: null })}>Saisir</Btn>}
              </span>
            </div>
          );
        })}
        {!data.rows.length && <Empty icon="event_busy" title="Personne de prévu ce jour-là">Remplissez le planning pour suivre les arrivées et les retards.</Empty>}
      </div>
      <p className="faint small">Chacun pointe à l’arrivée et au départ avec son code PIN personnel, sur l’écran de la caisse (bouton « Pointage »). Le PIN est remis à la création du compte ou avec « Nouveaux codes ».</p>
      {edit && <ClockSheet day={day} staff={edit.staff} entry={edit.entry} team={refs.team.filter(p => p.status !== 'suspended')} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function ClockSheet({ day, staff, entry, team, onClose, onDone }: { day: string; staff: string; entry: ClockEntry | null; team: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [who, setWho] = useState(staff);
  const [tin, setIn] = useState(entry ? hm(entry.in) : '');
  const [tout, setOut] = useState(entry?.out ? hm(entry.out) : '');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const name = team.find(p => p.id === who)?.name || '';
  const save = async () => {
    if (!who) return setErr('Choisissez la personne.');
    if (!tin) return setErr('Indiquez l’heure d’arrivée.');
    const r = await postApi('/api/team/clock/edit', { id: entry?.id, staff: who, day, in: tin, out: tout }, rid + (entry?.id || ''));
    if (!r.ok) return setErr(r.error);
    toast('Pointage enregistré · ' + name); onDone();
  };
  const del = async () => {
    const r = await postApi('/api/team/clock/' + entry!.id + '/delete', {});
    if (!r.ok) return setErr(r.error);
    toast('Pointage supprimé'); onDone();
  };
  return (
    <Sheet title={entry ? 'Corriger le pointage' : 'Ajouter un pointage'} sub={cap(dateFr(dayDate(day), { weekday: 'long', day: 'numeric', month: 'long' }))} width="narrow" onClose={onClose}
      foot={<>{entry && <Btn variant="danger-outline" size="lg" icon="delete" onClick={() => void del()}>Supprimer</Btn>}<div className="grow" /><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      {staff ? <p><b>{name}</b></p> : (
        <Field label="Personne">
          <select className="input select" value={who} onChange={e => setWho(e.target.value)}>
            <option value="">Choisir…</option>
            {team.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      <div className="ppl-2">
        <Field label="Arrivée"><TextInput type="time" value={tin} onChange={e => setIn(e.target.value)} /></Field>
        <Field label="Départ" hint="Vide = encore en service. Avant l’arrivée = le lendemain."><TextInput type="time" value={tout} onChange={e => setOut(e.target.value)} /></Field>
      </div>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

// ---------- payroll ----------
type PayRow = { staff: string; name: string; role: string; base: number; planned: number; plannedSet: boolean; worked: number; workedFix: boolean; gross: number; adv: number; tab: number; other: number; note: string; net: number; src?: string; carry?: number };
/** what is left of advances above the pay: carried to next month as an advance */
const carryOf = (r: PayRow) => r.carry ?? Math.max(0, -r.net);
type Advance = { id: string; staff: string; name: string; at: number; amount: number; note: string; who: string; cancelled: boolean };
type PayData = { month: string; paid: boolean; paidAt?: number; src?: string; rows: PayRow[]; advances: Advance[] };

function Pay() {
  const st = useAppState();
  const refs = useRefs();
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const { data, error, reload } = useApi<PayData>('/api/team/pay?month=' + month);
  const [sheet, setSheet] = useState<{ k: 'adjust'; row: PayRow } | { k: 'adv' } | { k: 'close' } | null>(null);
  const nav = (
    <div className="ppl-nav">
      <button type="button" className="icon-btn" aria-label="Mois précédent" onClick={() => setMonth(addMonths(month, -1))}><Icon name="chevron_left" /></button>
      <b>Paie · {monthName(month)}</b>
      <button type="button" className="icon-btn" aria-label="Mois suivant" onClick={() => setMonth(addMonths(month, 1))}><Icon name="chevron_right" /></button>
    </div>
  );
  if (!data || data.month !== month) return <>{nav}<Loading error={error} /></>;
  const tot = data.rows.reduce((t, r) => t + Math.max(0, r.net), 0);
  const minus = (n: number) => (n ? '−' + fmt(n) : '—');
  return (
    <>
      <div className="ppl-bar">
        {nav}
        <div className="grow" />
        {data.paid ? <span className="pill ok"><Icon name="check_circle" />Payée le {dateFr(data.paidAt || 0, { day: 'numeric', month: 'long' })} · {data.src === 'caisse' ? 'caisse' : 'banque'}</span>
          : <Btn variant="outline" size="md" icon="price_check" onClick={() => setSheet({ k: 'adv' })}>Avance sur salaire</Btn>}
      </div>
      <div className="card stk-table">
        <div className="stk-row th pay"><span>Employé</span><span>Poste</span><span className="num">Base</span><span className="num">Jours</span><span className="num">Brut</span><span className="num">Avances</span><span className="num">Ardoise</span><span className="num">Retenues</span><span className="num">Net à payer</span></div>
        {data.rows.map(r => {
          const Row = data.paid ? 'div' : 'button';
          return (
            <Row key={r.staff} type={data.paid ? undefined : 'button'} className="stk-row pay" onClick={data.paid ? undefined : () => setSheet({ k: 'adjust', row: r })}>
              <span className="stk-name"><b className="ellipsis">{r.name}</b>{r.note && <span className="faint small ellipsis">{r.note}</span>}</span>
              <span className="muted">{r.role}</span>
              <span className="num tnum muted">{fmt(r.base)}</span>
              <span className="num tnum muted" title={r.plannedSet ? 'Jours travaillés / jours prévus au planning' : 'Rien au planning : 26 jours par défaut'}>{r.worked} / {r.planned}{!r.plannedSet && '*'}{r.workedFix && ' ✎'}</span>
              <span className="num tnum">{fmt(r.gross)}</span>
              <span className="num tnum bad-ink">{minus(r.adv)}</span>
              <span className="num tnum bad-ink">{minus(r.tab)}</span>
              <span className="num tnum bad-ink">{minus(r.other)}</span>
              <span className="num tnum" title={carryOf(r) ? 'Avances au-delà du salaire : ' + money(carryOf(r)) + ' reportés en avance sur le mois suivant' : undefined}><b>{money(Math.max(0, r.net))}</b>{carryOf(r) > 0 && <span className="faint small"> · {fmt(carryOf(r))} reporté</span>}</span>
            </Row>
          );
        })}
        {!data.rows.length && <Empty icon="payments" title="Personne à payer ce mois-ci">Indiquez le salaire de base dans la fiche de chaque membre (Équipe & comptes).</Empty>}
        <div className="stk-tr-foot">
          <span className="grow faint small">Brut = base × jours pointés ÷ jours prévus (* 26 jours quand rien n’est prévu), jamais plus que la base. L’ardoise du personnel est retenue dans la limite du salaire. {!data.paid && 'Touchez une ligne pour corriger les jours ou ajouter une retenue.'} Cotisations CNSS à paramétrer.</span>
          <span>Total net <b className="tnum">{money(tot)}</b></span>
          <Btn variant="outline" size="md" icon="print" disabled={!data.rows.length} onClick={() => printSlips(data, st.settings?.name || 'Au Village')}>Bulletins</Btn>
          {!data.paid && <Btn variant="primary" size="md" icon="done_all" disabled={!data.rows.length} onClick={() => setSheet({ k: 'close' })}>Marquer comme payé</Btn>}
        </div>
      </div>
      {data.advances.length > 0 && (
        <div className="card stk-table">
          <div className="card-head"><h3>Avances de {monthName(month)}</h3><span className="muted small">{money(data.advances.filter(a => !a.cancelled).reduce((t, a) => t + a.amount, 0))}</span></div>
          {data.advances.map(a => (
            <div key={a.id} className={cx('stk-row adv', a.cancelled && 'off')}>
              <span className="tnum muted">{dateFr(a.at, { day: 'numeric', month: 'short' })}</span>
              <span className="stk-name"><b>{a.name}</b>{a.note && <span className="faint small">{a.note}</span>}</span>
              <span className="muted small">par {a.who}</span>
              <span className="num tnum">{a.cancelled ? <s>{money(a.amount)}</s> : <b>{money(a.amount)}</b>}</span>
              <span className="num">{!a.cancelled && !data.paid && <Btn variant="danger-ghost" size="sm" onClick={async () => { const r = await postApi('/api/team/advances/' + a.id + '/cancel', {}); if (!r.ok) toast(r.error, true); else { toast('Avance annulée'); reload(); } }}>Annuler</Btn>}{a.cancelled && <span className="pill gray">Annulée</span>}</span>
            </div>
          ))}
        </div>
      )}
      {sheet?.k === 'adjust' && <AdjustSheet month={month} row={sheet.row} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet?.k === 'adv' && <AdvanceSheet month={month} team={refs.team.filter(p => p.status !== 'suspended' && (p.base || 0) > 0)} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
      {sheet?.k === 'close' && <ClosePaySheet month={month} total={tot} n={data.rows.length} onClose={() => setSheet(null)} onDone={() => { setSheet(null); reload(); }} />}
    </>
  );
}

function AdjustSheet({ month, row, onClose, onDone }: { month: string; row: PayRow; onClose: () => void; onDone: () => void }) {
  const [worked, setWorked] = useState(row.workedFix ? String(row.worked) : '');
  const [other, setOther] = useState(row.other ? String(row.other) : '');
  const [note, setNote] = useState(row.note);
  const [err, setErr] = useState('');
  const save = async () => {
    const r = await postApi('/api/team/pay/adjust', { month, staff: row.staff, worked: worked.trim() === '' ? null : Number(worked), other: Number(other.replace(/\s/g, '') || 0), note });
    if (!r.ok) return setErr(r.error);
    toast('Paie de ' + row.name + ' ajustée'); onDone();
  };
  return (
    <Sheet title={'Ajuster · ' + row.name} sub={'Paie de ' + monthName(month)} width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer</Btn></>}>
      <Field label="Jours travaillés" hint={'Pointés : vide pour garder le pointage. Prévus : ' + row.planned + (row.plannedSet ? '' : ' (par défaut)') + '.'}>
        <TextInput inputMode="numeric" value={worked} placeholder={row.workedFix ? '' : String(row.worked)} onChange={e => setWorked(e.target.value.replace(/\D/g, ''))} />
      </Field>
      <Field label="Autre retenue (F)" hint="Casse, perte de caisse…"><TextInput inputMode="numeric" value={other} onChange={e => setOther(e.target.value.replace(/[^\d]/g, ''))} /></Field>
      <Field label="Motif"><TextInput value={note} onChange={e => setNote(e.target.value)} maxLength={120} /></Field>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

function AdvanceSheet({ month, team, onClose, onDone }: { month: string; team: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const [who, setWho] = useState('');
  const [amount, setAmount] = useState('');
  const [src, setSrc] = useState<'caisse' | 'banque'>('caisse');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const save = async () => {
    if (!who) return setErr('Choisissez la personne.');
    const r = await postApi('/api/team/advances', { staff: who, amount: Number(amount || 0), month, src, note }, rid);
    if (!r.ok) return setErr(r.error);
    toast(r.data.warning || 'Avance de ' + money(Number(amount)) + ' enregistrée', !!r.data.warning); onDone();
  };
  return (
    <Sheet title="Avance sur salaire" sub={'Retirée de la paie de ' + monthName(month)} width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Enregistrer l’avance</Btn></>}>
      <Field label="Personne">
        <select className="input select" value={who} onChange={e => setWho(e.target.value)}>
          <option value="">Choisir…</option>
          {team.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <Field label="Montant (F)"><TextInput inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} /></Field>
      <Field label="Payée depuis"><Seg value={src} onChange={setSrc} options={[['caisse', 'La caisse'], ['banque', 'La banque']]} /></Field>
      <Field label="Motif"><TextInput value={note} onChange={e => setNote(e.target.value)} maxLength={120} /></Field>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

function ClosePaySheet({ month, total, n, onClose, onDone }: { month: string; total: number; n: number; onClose: () => void; onDone: () => void }) {
  const [src, setSrc] = useState<'banque' | 'caisse'>('banque');
  const [err, setErr] = useState('');
  const [rid] = useRid();
  const save = async () => {
    const r = await postApi('/api/team/pay/close', { month, src }, rid);
    if (!r.ok) return setErr(r.error);
    toast(r.data.warning || 'Paie de ' + monthName(month) + ' payée · ' + money(r.data.total) + (r.data.carried ? ' · ' + money(r.data.carried) + ' d’avances reportés' : ''), !!r.data.warning); onDone();
  };
  return (
    <Sheet title="Marquer la paie comme payée" sub={monthName(month) + ' · ' + plural(n, 'salarié', 'salariés') + ' · ' + money(total)} width="narrow" onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" onClick={() => void save()}>Confirmer le paiement</Btn></>}>
      <Field label="Payée depuis"><Seg value={src} onChange={setSrc} options={[['banque', 'La banque'], ['caisse', 'La caisse']]} /></Field>
      <p className="muted small">Les montants sont figés, les ardoises du personnel sont soldées de ce qui a été retenu, et la paie passe dans les dépenses (Salaires). Elle ne se modifie plus ensuite.</p>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
function printSlips(d: PayData, name: string) {
  const F = (n: number) => fmt(n, ' ') + ' F';
  const slip = (r: PayRow) => `<section><header><b>${esc(name)}</b><span>Bulletin de paie · ${esc(monthName(d.month))}</span></header>
    <h2>${esc(r.name)}</h2><p>${esc(r.role)}</p>
    <table><tr><td>Salaire de base</td><td>${F(r.base)}</td></tr><tr><td>Jours travaillés / prévus</td><td>${r.worked} / ${r.planned}</td></tr>
    <tr class="b"><td>Salaire brut</td><td>${F(r.gross)}</td></tr>
    ${r.adv ? `<tr><td>Avances</td><td>−${F(r.adv)}</td></tr>` : ''}${r.tab ? `<tr><td>Ardoise</td><td>−${F(r.tab)}</td></tr>` : ''}${r.other ? `<tr><td>Retenue${r.note ? ' · ' + esc(r.note) : ''}</td><td>−${F(r.other)}</td></tr>` : ''}
    <tr class="t"><td>Net à payer</td><td>${F(Math.max(0, r.net))}</td></tr>${carryOf(r) ? `<tr><td>Reste d’avance reporté sur le mois suivant</td><td>${F(carryOf(r))}</td></tr>` : ''}</table>
    <footer><span>Signature de l’employé</span><span>Signature de l’employeur</span></footer></section>`;
  const w = window.open('', '_blank');
  if (!w) return toast('Autorisez les fenêtres pour imprimer les bulletins', true);
  w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bulletins ${esc(monthName(d.month))}</title><style>
    body{font-family:system-ui,sans-serif;color:#14201B;margin:0} section{page-break-after:always;padding:32px 40px;max-width:640px}
    header{display:flex;justify-content:space-between;border-bottom:2px solid #14201B;padding-bottom:8px;margin-bottom:18px} h2{margin:0 0 2px} p{margin:0 0 18px;color:#5E625F}
    table{width:100%;border-collapse:collapse} td{padding:8px 0;border-bottom:1px solid #E4E1DB} td:last-child{text-align:right;font-variant-numeric:tabular-nums}
    tr.b td{font-weight:600} tr.t td{font-weight:700;font-size:18px;border-bottom:2px solid #14201B}
    footer{display:flex;justify-content:space-between;margin-top:56px;color:#5E625F;font-size:13px} footer span{border-top:1px solid #8E918D;padding-top:6px;width:40%}
  </style></head><body>${d.rows.map(slip).join('')}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 200);
}

// ---------- performance ----------
type PerfRow = { staff: string; name: string; ca: number; tables: number; covers: number; comps: number; serve: number | null; cancels: number };

function Perf() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const { data, error } = useApi<{ days: number; rows: PerfRow[] }>('/api/team/perf?days=' + days, ['people', 'hello']);
  const max = useMemo(() => Math.max(1, ...(data?.rows || []).map(r => r.ca)), [data]);
  return (
    <>
      <div className="ppl-bar"><Seg value={days} onChange={setDays} options={[['7', '7 jours'], ['30', '30 jours'], ['90', '90 jours']]} /></div>
      {!data ? <Loading error={error} /> : (
        <div className="card stk-table">
          <div className="stk-row th perf"><span>Serveur</span><span>Chiffre d’affaires · {days} jours</span><span className="num">Tables</span><span className="num">Couverts</span><span className="num">Addition moy.</span><span className="num">Prêt → servi</span><span className="num">Annulations</span><span className="num">Remises</span></div>
          {data.rows.map(r => (
            <div key={r.staff} className="stk-row perf">
              <span className="stk-name"><b className="ellipsis">{r.name}</b></span>
              <span className="pf-bar"><i><b style={{ width: Math.round(r.ca / max * 100) + '%' }} /></i><span className="tnum">{money(r.ca)}</span></span>
              <span className="num tnum">{r.tables}</span>
              <span className="num tnum">{r.covers}</span>
              <span className="num tnum">{r.tables ? money(r.ca / r.tables) : '—'}</span>
              <span className={cx('num tnum', r.serve != null && r.serve > 8 && 'bad-ink')}>{r.serve == null ? '—' : String(r.serve).replace('.', ',') + ' min'}</span>
              <span className={cx('num tnum', r.cancels > 4 && 'bad-ink')}>{r.cancels}</span>
              <span className="num tnum">{r.comps}</span>
            </div>
          ))}
          {!data.rows.length && <Empty icon="leaderboard" title="Pas encore de ventes sur la période">Les chiffres apparaissent dès les premières additions encaissées.</Empty>}
          <div className="stk-tr-foot"><span className="faint small">« Prêt → servi » : temps moyen entre « Prêt » en cuisine ou au bar et « Servi » sur la tablette. Annulations : articles annulés sur ses tables. Remises : additions encaissées avec une remise ou un offert.</span></div>
        </div>
      )}
    </>
  );
}
