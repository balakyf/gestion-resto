// Orders that don't start at a table: delivery; and the reservation book.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { cap, dateFr, money, plural } from '../../lib/format';
import type { Resa, ResaStatus } from '../../lib/types';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Sheet, Stepper, TextInput, cx } from '../../ui/ui';
import { createTakeaway, dayKey, nextOrderId, saveResa, setResaStatus } from './actions';
import { FEES } from '../cashier/online';
import type { TabletScreen } from './Tablet';


/** a titled set of buttons: not a <label>, so a tap beside the buttons never picks the first one */
const Group = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="field" role="group" aria-label={label}>{label}{children}</div>;

export function NewDeliverySheet({ me, onClose, onCreated }: { me: string; onClose: () => void; onCreated: (tid: string) => void }) {
  const store = getStore();
  const [f, setF] = useState({ name: '', tel: '', addr: '', landmark: '', fee: 1000 }), [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => { setF({ ...f, [k]: e.target.value }); setErr(''); };
  const create = () => {
    if (!f.name.trim()) return setErr('Indiquez le nom du client.');
    if (!f.tel.trim()) return setErr('Le téléphone est obligatoire pour une livraison.');
    if (!f.addr.trim()) return setErr('Indiquez le quartier ou l’adresse.');
    const id = nextOrderId(store.state, 'deliv');
    store.update(createTakeaway(id, me, { name: f.name.trim(), tel: f.tel.trim(), addr: f.addr.trim(), landmark: f.landmark.trim() }, 'deliv', f.fee));
    toast('Livraison ' + id + ' créée');
    onCreated(id);
  };
  return (
    <Sheet title="Nouvelle livraison" sub="Le livreur encaisse en espèces et remet l’argent à la caisse." onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" icon="add_circle" onClick={create}>Créer et prendre la commande</Btn></>}>
      <div className="form-2">
        <Field label="Nom du client"><TextInput value={f.name} onChange={set('name')} placeholder="ex. M. Adjovi" autoFocus /></Field>
        <Field label="Téléphone"><TextInput value={f.tel} onChange={set('tel')} placeholder="90 00 00 00" inputMode="tel" /></Field>
        <Field label="Quartier, rue"><TextInput value={f.addr} onChange={set('addr')} placeholder="ex. Bè Kpota, rue des Palmiers" /></Field>
        <Field label="Repère (facultatif)"><TextInput value={f.landmark} onChange={set('landmark')} placeholder="ex. derrière la pharmacie" /></Field>
      </div>
      <Group label="Frais de livraison"><div className="chips">{FEES.map(x => <Chip key={x} on={f.fee === x} onClick={() => setF({ ...f, fee: x })}>{money(x)}</Chip>)}</div></Group>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

const ST: Record<ResaStatus, [string, string]> = { upcoming: ['À venir', 'gray'], seated: ['Installés', 'ok'], noshow: ['Absents', 'bad'], cancelled: ['Annulée', 'plain'] };
const dayLabel = (key: string, now: number) => {
  if (key === dayKey(0, now)) return 'Aujourd’hui';
  if (key === dayKey(1, now)) return 'Demain';
  if (key === dayKey(-1, now)) return 'Hier';
  return cap(dateFr(new Date(key + 'T12:00:00'), { weekday: 'long', day: 'numeric', month: 'short' }));
};

/** The reservation book: a week of days, the bookings of the chosen day, and what happened to each. */
export function ResaScreen({ me, go }: { me: string; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow(60000), store = getStore();
  const [day, setDay] = useState(() => dayKey(0));
  const [sheet, setSheet] = useState(false);
  const all = Object.values(st.resa || {});
  const days = Array.from({ length: 7 }, (_, i) => dayKey(i, now));
  const rows = all.filter(r => r.day === day).sort((a, b) => a.at.localeCompare(b.at));
  const today = day === dayKey(0, now);
  const covers = rows.filter(r => r.status !== 'cancelled' && r.status !== 'noshow').reduce((a, r) => a + r.n, 0);
  const mark = (r: Resa, s: ResaStatus) => { store.update(setResaStatus(r.id, s)); toast(r.name + ' · ' + ST[s][0].toLowerCase()); };
  return (
    <div className="tab-screen">
      <header className="tab-bar">
        <Btn variant="soft" icon="arrow_back" onClick={() => go({ k: 'plan' })}>Plan</Btn>
        <h1 className="pf-title">Réservations</h1>
        <div className="grow" />
        <Btn variant="primary" icon="add" onClick={() => setSheet(true)}>Nouvelle réservation</Btn>
      </header>
      <div className="pf">
        <aside className="pf-side">
          <nav className="pf-tabs resa-days">
            {days.map(d => {
              const n = all.filter(r => r.day === d && r.status !== 'cancelled').length;
              return <button key={d} type="button" className={cx(d === day && 'on')} onClick={() => setDay(d)}><Icon name={d === days[0] ? 'today' : 'event'} /><span className="grow">{dayLabel(d, now)}</span>{n > 0 && <span className="tnum resa-n">{n}</span>}</button>;
            })}
          </nav>
        </aside>
        <section className="pf-main scroll">
          <div className="pf-head"><h2>{dayLabel(day, now)}</h2><span className="muted">{plural(rows.filter(r => r.status !== 'cancelled').length, 'réservation', 'réservations')} · {plural(covers, 'couvert', 'couverts')}</span></div>
          <div className="card resa-list">
            {rows.map(r => {
              const off = r.status === 'cancelled' || r.status === 'noshow', busy = !!st.orders[r.table];
              return (
                <div key={r.id} className={cx('resa-row', off && 'off')}>
                  <span className="resa-at tnum">{r.at}</span>
                  <div className="grow resa-who">
                    <b>{r.name}</b>
                    <span className="muted">{plural(r.n, 'personne', 'personnes')} · Table {r.table}{refs.zoneOfTable(r.table) ? ' · ' + refs.zoneOfTable(r.table) : ''}{today && r.status === 'upcoming' && busy ? ' · table occupée en ce moment' : ''}</span>
                    <span className="faint"><Icon name="call" size={15} /> {r.tel} · Saisie par {r.by || '—'}</span>
                    {r.note && <span className="resa-note">« {r.note} »</span>}
                  </div>
                  <span className={cx('pill', ST[r.status][1])}>{ST[r.status][0]}</span>
                  <div className="resa-acts">
                    {today && r.status === 'upcoming' && <>
                      <Btn variant="primary" size="sm" icon="event_seat" onClick={() => go({ k: 'plan', seat: r.id })}>Arrivés</Btn>
                      <Btn variant="outline" size="sm" onClick={() => mark(r, 'noshow')}>Absents</Btn>
                    </>}
                    {r.status === 'upcoming' && <Btn variant="soft" size="sm" onClick={() => mark(r, 'cancelled')}>Annuler</Btn>}
                    {(r.status === 'noshow' || r.status === 'cancelled') && day >= dayKey(0, now) && <Btn variant="soft" size="sm" onClick={() => mark(r, 'upcoming')}>Rétablir</Btn>}
                  </div>
                </div>
              );
            })}
            {!rows.length && <Empty small icon="event_available" title="Aucune réservation ce jour-là" action={<Btn variant="outline" icon="add" onClick={() => setSheet(true)}>Nouvelle réservation</Btn>} />}
          </div>
        </section>
      </div>
      {sheet && <NewResaSheet me={me} day={day} onClose={() => setSheet(false)} onSaved={d => { setSheet(false); setDay(d); }} />}
    </div>
  );
}

const TIMES = ['12:00', '12:30', '13:00', '13:30', '19:00', '19:30', '20:00', '20:30', '21:00', '21:30'];

export function NewResaSheet({ me, day: day0, onClose, onSaved }: { me: string; day: string; onClose: () => void; onSaved: (day: string) => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore(), now = useNow(60000);
  const days = Array.from({ length: 7 }, (_, i) => dayKey(i, now));
  const [f, setF] = useState({ name: '', tel: '', n: 2, day: days.includes(day0) ? day0 : days[0], at: '20:00', table: '', note: '' }), [err, setErr] = useState('');
  const up = (p: Partial<typeof f>) => { setF({ ...f, ...p }); setErr(''); };
  const taken = new Set(Object.values(st.resa || {}).filter(r => r.day === f.day && r.status === 'upcoming').map(r => r.table));
  const zones = refs.zones.map(z => ({ z, ts: refs.tables.filter(t => t.zone === z.id && t.seats >= f.n && !taken.has(t.id)) })).filter(x => x.ts.length);
  const save = () => {
    if (!f.name.trim()) return setErr('Indiquez le nom du client.');
    if (!f.tel.trim()) return setErr('Indiquez un numéro de téléphone.');
    if (!f.table) return setErr('Choisissez une table.');
    const id = 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    store.update(saveResa({ id, day: f.day, at: f.at, name: f.name.trim(), tel: f.tel.trim(), n: f.n, table: f.table, note: f.note.trim(), status: 'upcoming', by: refs.person(me)?.short || getStore().me?.short }));
    toast('Réservation enregistrée · Table ' + f.table + ' à ' + f.at);
    onSaved(f.day);
  };
  return (
    <Sheet title="Nouvelle réservation" onClose={onClose} width="wide"
      foot={<><ErrorLine>{err}</ErrorLine><span className="grow" /><Btn variant="primary" size="lg" icon="event_available" onClick={save}>Enregistrer la réservation</Btn></>}>
      <div className="resa-form">
        <Field label="Nom"><TextInput value={f.name} onChange={e => up({ name: e.target.value })} placeholder="ex. M. Lawson" autoFocus /></Field>
        <Field label="Téléphone"><TextInput value={f.tel} onChange={e => up({ tel: e.target.value })} placeholder="90 00 00 00" inputMode="tel" /></Field>
        <Group label="Personnes"><Stepper value={f.n} onMinus={() => up({ n: Math.max(1, f.n - 1), table: '' })} onPlus={() => up({ n: f.n + 1, table: '' })} label="Personnes" /></Group>
      </div>
      <Group label="Jour"><div className="chips">{days.map(d => <Chip key={d} on={f.day === d} onClick={() => up({ day: d, table: '' })}>{dayLabel(d, now)}</Chip>)}</div></Group>
      <Group label="Heure"><div className="chips">{TIMES.map(t => <Chip key={t} size="sm" on={f.at === t} onClick={() => up({ at: t })}>{t}</Chip>)}</div></Group>
      <Group label="Table libre ce jour-là, assez grande">
        {zones.map(({ z, ts }) => <div key={z.id} className="split-zone"><span className="faint">{z.name}</span><div className="chips">{ts.map(t => <Chip key={t.id} size="sm" on={f.table === t.id} onClick={() => up({ table: t.id })} sub={t.seats + ' pl.'}>{t.id}</Chip>)}</div></div>)}
        {!zones.length && <p className="faint">Aucune table libre de {f.n} places ce jour-là.</p>}
      </Group>
      <Field label="Note (facultatif)"><TextInput value={f.note} onChange={e => up({ note: e.target.value })} placeholder="ex. anniversaire, chaise bébé" /></Field>
    </Sheet>
  );
}

/** A free table booked today: who is expected, then seat them (or other guests before them). */
export function ResaSheet({ resa: r, onClose, onSeat, onOther }: { resa: Resa; onClose: () => void; onSeat: () => void; onOther: () => void }) {
  const refs = useRefs();
  return (
    <Sheet title={'Table ' + r.table + (refs.zoneOfTable(r.table) ? ' · ' + refs.zoneOfTable(r.table) : '')} sub={'Réservée à ' + r.at} onClose={onClose} width="narrow"
      foot={<><Btn variant="soft" size="lg" onClick={onOther}>Autres clients</Btn><Btn variant="primary" size="lg" icon="event_seat" onClick={onSeat}>Installer les clients</Btn></>}>
      <div className="resa-card">
        <b>{r.name}</b>
        <span className="muted"><Icon name="group" size={18} /> {plural(r.n, 'personne', 'personnes')}</span>
        <span className="muted"><Icon name="call" size={18} /> {r.tel}</span>
        {r.note && <span className="resa-note">« {r.note} »</span>}
        <span className="faint">Saisie par {r.by || '—'}</span>
      </div>
    </Sheet>
  );
}
