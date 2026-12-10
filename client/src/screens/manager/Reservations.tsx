// Réservations: table bookings and private events. « À rappeler » holds the website's requests (the till handles
// them too), « À venir » the confirmed ones (editable, and bookings taken on the phone are added here), « Passées »
// the last 90 days, loaded from the server when the tab opens.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { getStore } from '../../lib/store';
import { useAppState, useNow } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import type { EventReq, EventStatus, Resa, ResaStatus } from '../../lib/types';
import { Btn, Empty, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';
import { dayKey, saveResa } from '../tablet/actions';
import { EventSheet, ResaSheet, dayText } from '../cashier/BookingRequests';
import { reqId, waitingRequests } from '../cashier/bookings';

type Tab = 'todo' | 'next' | 'past';
type Row = { kind: 'resa'; r: Resa } | { kind: 'event'; e: EventReq };
const RESA_LABEL: Record<ResaStatus, string> = { request: 'À rappeler', upcoming: 'À venir', seated: 'Installés', noshow: 'Absents', cancelled: 'Annulée', refused: 'Refusée' };
const EVENT_LABEL: Record<EventStatus, string> = { request: 'À rappeler', confirmed: 'Confirmé', refused: 'Refusé' };
const dayOfRow = (x: Row) => (x.kind === 'resa' ? x.r.day : x.e.day);
const timeOfRow = (x: Row) => (x.kind === 'resa' ? x.r.at : '');

export function Reservations() {
  const st = useAppState();
  const now = useNow(60000);
  const today = dayKey(0, now);
  const [tab, setTab] = useState<Tab>('todo');
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const [past, setPast] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const todo = waitingRequests(st);
  const next: Row[] = [
    ...Object.values(st.resa || {}).filter(r => r.day >= today && (r.status === 'upcoming' || r.status === 'seated')).map(r => ({ kind: 'resa' as const, r })),
    ...Object.values(st.events || {}).filter(e => e.day >= today && e.status === 'confirmed').map(e => ({ kind: 'event' as const, e })),
  ].sort((a, b) => dayOfRow(a).localeCompare(dayOfRow(b)) || timeOfRow(a).localeCompare(timeOfRow(b)));

  useEffect(() => {
    if (tab !== 'past' || past) return;
    api('GET', '/api/site/past?days=90').then(r => {
      if (r.status !== 200 || !r.data) { setErr(r.data?.error || 'Historique indisponible'); return; }
      const rows: Row[] = [...r.data.resa.map((x: Resa) => ({ kind: 'resa' as const, r: x })), ...r.data.events.map((x: EventReq) => ({ kind: 'event' as const, e: x }))];
      setPast(rows.sort((a, b) => dayOfRow(b).localeCompare(dayOfRow(a)) || timeOfRow(b).localeCompare(timeOfRow(a))));
    });
  }, [tab, past]);

  const list: Row[] = tab === 'todo' ? todo : tab === 'next' ? next : past || [];
  let lastDay = '';
  return (
    <div className="jrn">
      <div className="rep-bar">
        <Seg value={tab} onChange={setTab} options={[['todo', 'À rappeler · ' + todo.length], ['next', 'À venir · ' + next.length], ['past', 'Passées (90 jours)']]} />
        <div className="grow" />
        <Btn variant="primary" icon="add" onClick={() => setOpen('new')}>Nouvelle réservation</Btn>
      </div>
      <section className="card jrn-list">
        {tab === 'past' && !past ? (err ? <Empty icon="cloud_off" title="Historique indisponible">{err}</Empty> : <Empty small icon="hourglass_top" title="Chargement…" />)
          : !list.length ? <Empty icon="event_seat" title={tab === 'todo' ? 'Aucune demande à rappeler' : tab === 'next' ? 'Aucune réservation à venir' : 'Rien sur les 90 derniers jours'}>
            {tab === 'todo' ? 'Les réservations et demandes d’événement envoyées depuis le site arrivent ici et sonnent à la caisse.' : ''}</Empty>
          : list.map(x => {
            const d = dayOfRow(x), head = tab !== 'todo' && d !== lastDay ? (lastDay = d) : '';
            const id = x.kind === 'resa' ? x.r.id : x.e.id;
            return (
              <div key={x.kind + id}>
                {head && <div className="jrn-day section-label">{dayText(head)}</div>}
                <button type="button" className="jrn-row resa-row" onClick={() => tab !== 'past' && setOpen(x)} disabled={tab === 'past'}>
                  <span className="jrn-ic"><Icon name={x.kind === 'resa' ? 'event_seat' : 'celebration'} size={18} /></span>
                  {x.kind === 'resa' ? <>
                    <span className="tnum jrn-at">{x.r.at}</span>
                    <span className="grow ellipsis"><b>{x.r.name}</b> · {x.r.n} pers.{x.r.table ? ' · Table ' + x.r.table : x.r.zone ? ' · ' + x.r.zone : ''}{tab === 'todo' ? ' · ' + dayText(x.r.day) : ''}</span>
                    <span className={cx('lab', x.r.status === 'request' && 'warn')}>{RESA_LABEL[x.r.status]}</span>
                  </> : <>
                    <span className="tnum jrn-at" />
                    <span className="grow ellipsis"><b>{x.e.type}</b> · {x.e.name} · {x.e.guests} invités · {x.e.space}{tab === 'todo' ? ' · ' + dayText(x.e.day) : ''}{x.e.staffNote ? ' · ' + x.e.staffNote : ''}</span>
                    <span className={cx('lab', x.e.status === 'request' && 'warn')}>{EVENT_LABEL[x.e.status]}</span>
                  </>}
                </button>
              </div>
            );
          })}
      </section>
      {open === 'new' && <ResaEdit onClose={() => setOpen(null)} />}
      {open && open !== 'new' && tab === 'todo' && open.kind === 'resa' && todo.some(x => reqId(x) === open.r.id) && <ResaSheet r={open.r} onClose={() => setOpen(null)} />}
      {open && open !== 'new' && tab === 'todo' && open.kind === 'event' && todo.some(x => reqId(x) === open.e.id) && <EventSheet e={open.e} onClose={() => setOpen(null)} />}
      {open && open !== 'new' && tab === 'next' && open.kind === 'resa' && <ResaEdit r={st.resa[open.r.id] || open.r} onClose={() => setOpen(null)} />}
      {open && open !== 'new' && tab === 'next' && open.kind === 'event' && <EventEdit e={st.events[open.e.id] || open.e} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** a booking, new (taken on the phone) or confirmed: every field */
function ResaEdit({ r, onClose }: { r?: Resa; onClose: () => void }) {
  const st = useAppState();
  const [f, setF] = useState<Resa>(() => r || { id: 'm' + Date.now().toString(36), day: dayKey(0), at: '20:00', name: '', n: 2, tel: '', table: '', note: '', status: 'upcoming' });
  const [err, setErr] = useState('');
  const set = <K extends keyof Resa>(k: K, v: Resa[K]) => { setF({ ...f, [k]: v }); setErr(''); };
  const save = () => {
    if (!f.name.trim()) return setErr('Indiquez le nom du client');
    if (!f.tel.trim()) return setErr('Indiquez un numéro de téléphone');
    if (!f.table && f.status !== 'refused') return setErr('Choisissez une table');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(f.at)) return setErr('Date ou heure invalide');
    getStore().update(saveResa({ ...f, name: f.name.trim(), tel: f.tel.trim() }), { onDone: () => toast('Réservation enregistrée') });
    onClose();
  };
  return (
    <Sheet title={r ? 'Réservation · ' + r.name : 'Nouvelle réservation'} sub={r?.web ? 'Venue du site internet' : 'Prise au téléphone ou sur place'} onClose={onClose} width="wide"
      foot={<div className="cash-web-foot"><Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" icon="check" onClick={save}>Enregistrer</Btn></div>}>
      <div className="resa-form">
        <Field label="Nom"><TextInput value={f.name} maxLength={80} onChange={e => set('name', e.target.value)} /></Field>
        <Field label="Téléphone"><TextInput value={f.tel} maxLength={30} inputMode="tel" onChange={e => set('tel', e.target.value)} /></Field>
        <Field label="Date"><TextInput type="date" value={f.day} onChange={e => set('day', e.target.value)} /></Field>
        <Field label="Heure"><TextInput type="time" value={f.at} onChange={e => set('at', e.target.value)} /></Field>
        <Field label="Personnes"><TextInput inputMode="numeric" value={String(f.n)} onChange={e => set('n', Math.max(1, Math.min(200, parseInt(e.target.value.replace(/\D/g, ''), 10) || 1)))} /></Field>
        <Field label="Table">
          <select className="input" value={f.table} onChange={e => set('table', e.target.value)}>
            <option value="">—</option>
            {(st.floor?.tables || []).map(t => <option key={t.id} value={t.id}>{t.id}</option>)}
          </select>
        </Field>
        {r && <Field label="Statut">
          <select className="input" value={f.status} onChange={e => set('status', e.target.value as ResaStatus)}>
            {(['upcoming', 'seated', 'noshow', 'cancelled', 'refused'] as ResaStatus[]).map(s => <option key={s} value={s}>{RESA_LABEL[s]}</option>)}
          </select>
        </Field>}
        <Field label="Note" className="wide"><TextInput value={f.note} maxLength={300} onChange={e => set('note', e.target.value)} /></Field>
      </div>
      {err && <p className="bad-ink">{err}</p>}
    </Sheet>
  );
}

/** a confirmed event: date, guests, space, what was agreed, status */
function EventEdit({ e, onClose }: { e: EventReq; onClose: () => void }) {
  const [f, setF] = useState<EventReq>(e);
  const [guests, setGuests] = useState(String(e.guests));
  const [err, setErr] = useState('');
  const set = <K extends keyof EventReq>(k: K, v: EventReq[K]) => setF({ ...f, [k]: v });
  const save = () => {
    const g = parseInt(guests, 10);
    if (!(g >= 9 && g <= 500)) return setErr('Entre 9 et 500 invités');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.day)) return setErr('Date invalide');
    getStore().update(d => { d.events ||= {}; d.events[f.id] = { ...f, guests: g, staffNote: f.staffNote.trim() }; return { kind: 'event', text: 'Événement modifié · ' + f.type + ' · ' + f.name }; }, { onDone: () => toast('Événement enregistré') });
    onClose();
  };
  return (
    <Sheet title={'Événement · ' + e.type} sub={e.name + ' · ' + e.tel} onClose={onClose} width="wide"
      foot={<div className="cash-web-foot"><Btn variant="outline" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" icon="check" onClick={save}>Enregistrer</Btn></div>}>
      <div className="resa-form">
        <Field label="Date"><TextInput type="date" value={f.day} onChange={x => set('day', x.target.value)} /></Field>
        <Field label="Invités"><TextInput inputMode="numeric" value={guests} onChange={x => { setGuests(x.target.value.replace(/\D/g, '').slice(0, 3)); setErr(''); }} /></Field>
        <Field label="Espace">
          <select className="input" value={f.space} onChange={x => set('space', x.target.value)}>
            {['Paillote', 'Terrasse', 'Esplanade', 'Tout le village'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Statut">
          <select className="input" value={f.status} onChange={x => set('status', x.target.value as EventStatus)}>
            {(['confirmed', 'refused'] as EventStatus[]).map(s => <option key={s} value={s}>{EVENT_LABEL[s]}</option>)}
          </select>
        </Field>
        <label className="field wide">Ce qui a été convenu
          <textarea className="input" rows={3} maxLength={500} value={f.staffNote} onChange={x => set('staffNote', x.target.value)} />
        </label>
        {f.notes && <p className="muted wide">Demande du client : {f.notes}</p>}
      </div>
      {err && <p className="bad-ink">{err}</p>}
    </Sheet>
  );
}
