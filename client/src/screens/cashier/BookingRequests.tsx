// Table bookings and private event requests from the website, at the till (rules in bookings.ts): the block of requests waiting for a
// call (with today's bookings under it), the sheets to confirm or refuse them, and the ring. The ring is a hook
// mounted by Cashier.tsx itself, so a request still rings while the « Bar » view is shown.
import { useEffect, useRef, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago } from '../../lib/format';
import { chime } from '../../lib/chime';
import type { EventReq, Resa } from '../../lib/types';
import { Btn, Icon, Sheet, cx } from '../../ui/ui';
import { dayKey, setResaStatus } from '../tablet/actions';
import './requests.css';
import { REQ_REPEAT, confirmEvent, confirmResa, freshIds, refuseEvent, refuseResa, reqId, tableClashes, todayResas, waitingRequests, type Req } from './bookings';

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
/** « mar. 8 déc. » for AAAA-MM-JJ */
export const dayText = (day: string): string => { const t = Date.parse(day + 'T12:00:00Z'); return isNaN(t) ? day : dayFmt.format(t); };
const telText = (tel: string) => tel.replace(/(\d{2})(?=\d)/g, '$1 ');

/** a new request rings with a toast; while one waits longer than REQ_REPEAT, the chime comes back */
export function useBookingRing(): void {
  const st = useAppState();
  const list = waitingRequests(st);
  const seen = useRef<Set<string> | null>(null);
  const ids = list.map(reqId).join(',');
  useEffect(() => {
    const fresh = freshIds(seen.current, list);
    if (fresh.length) {
      const x = fresh[fresh.length - 1];
      chime();
      toast(x.kind === 'resa' ? 'Nouvelle réservation · ' + x.r.name : 'Nouvelle demande d’événement · ' + x.e.name);
    }
    seen.current = new Set(list.map(reqId));
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setInterval(() => {
      const late = waitingRequests(getStore().state).some(x => Date.now() - ((x.kind === 'resa' ? x.r.createdAt : x.e.createdAt) || Date.now()) > REQ_REPEAT);
      if (late) chime();
    }, REQ_REPEAT);
    return () => clearInterval(t);
  }, []);
}

/** the block in the till's « Encaisser » view: requests to call back, then today's bookings */
export function Bookings({ now }: { now: number }) {
  const st = useAppState();
  const list = waitingRequests(st);
  const today = todayResas(st, dayKey(0, now));
  const [open, setOpen] = useState<string | null>(null);
  const [todayOpen, setTodayOpen] = useState<string | null>(null);
  const cur = open ? list.find(x => reqId(x) === open) : undefined;
  const curToday = todayOpen ? today.find(r => r.id === todayOpen) : undefined;
  // handled on another screen meanwhile: the sheet closes
  useEffect(() => { if (open && !cur) setOpen(null); }, [open, cur]);
  if (!list.length && !today.length) return null;
  return (
    <section className="cash-web cash-resa" aria-label="Réservations">
      <div className="cash-web-title"><Icon name="event_seat" size={19} />Réservations · {list.length} à rappeler</div>
      <div className="cash-web-list scroll">
        {list.map(x => <ReqCard key={reqId(x)} x={x} now={now} onOpen={() => setOpen(reqId(x))} />)}
        {today.length > 0 && <div className="cash-resa-sub">Aujourd’hui</div>}
        {today.map(r => (
          <button key={r.id} type="button" className={cx('cash-resa-row', r.status === 'seated' && 'done')} onClick={() => setTodayOpen(r.id)}>
            <b className="tnum">{r.at}</b><span className="grow ellipsis">{r.name} · {r.n} pers.</span><span className="lab">{r.table}</span>
            {r.status === 'seated' && <Icon name="check" size={18} />}
          </button>
        ))}
      </div>
      {cur?.kind === 'resa' && <ResaSheet r={cur.r} onClose={() => setOpen(null)} />}
      {cur?.kind === 'event' && <EventSheet e={cur.e} onClose={() => setOpen(null)} />}
      {curToday && <TodaySheet r={curToday} onClose={() => setTodayOpen(null)} />}
    </section>
  );
}

function ReqCard({ x, now, onOpen }: { x: Req; now: number; onOpen: () => void }) {
  const at = (x.kind === 'resa' ? x.r.createdAt : x.e.createdAt) || now;
  const tel = x.kind === 'resa' ? x.r.tel : x.e.tel;
  return (
    <div className={cx('cash-web-card', now - at > REQ_REPEAT && 'late')} role="button" tabIndex={0} onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen(); }}>
      {x.kind === 'resa' ? <>
        <span className="cash-web-top"><b className="ellipsis">{x.r.name} · {x.r.n} pers.</b><span className="muted tnum">il y a {ago(at, now)}</span></span>
        <span className="muted ellipsis">{dayText(x.r.day)} à {x.r.at}{x.r.zone ? ' · ' + x.r.zone : ''}</span>
      </> : <>
        <span className="cash-web-top"><b className="ellipsis">Événement · {x.e.type}</b><span className="muted tnum">il y a {ago(at, now)}</span></span>
        <span className="muted ellipsis">{x.e.name} · {x.e.guests} invités · {dayText(x.e.day)} · {x.e.space}</span>
      </>}
      <span className="cash-web-sum">
        <a className="cash-web-tel small" href={'tel:' + tel} onClick={e => e.stopPropagation()}><Icon name="call" size={18} />{telText(tel)}</a>
        <span className="muted">Appeler, puis toucher</span>
      </span>
    </div>
  );
}

/** confirm a booking request with a table (tables of the wished area first), or refuse it */
export function ResaSheet({ r, onClose }: { r: Resa; onClose: () => void }) {
  const st = useAppState();
  const [table, setTable] = useState('');
  const floor = st.floor || { zones: [], tables: [] };
  const zoneName = (id: string) => floor.zones.find(z => z.id === id)?.name || '';
  const wished = floor.zones.find(z => z.name === r.zone)?.id;
  const tables = floor.tables.slice().sort((a, b) => Number(b.zone === wished) - Number(a.zone === wished));
  const taken = tableClashes(st, r.day, r.at, r.id);
  const clash = table ? taken[table] : undefined;
  const confirm = () => {
    if (!table) return;
    getStore().update(confirmResa(r.id, table), { onDone: () => toast('Réservation confirmée · Table ' + table) });
    onClose();
  };
  const refuse = () => { getStore().update(refuseResa(r.id)); onClose(); };
  return (
    <Sheet title={'Réservation · ' + r.name} sub={'Appelez le client, puis confirmez avec une table ou refusez'} onClose={onClose} width="wide"
      foot={<div className="cash-web-foot">
        <Btn variant="danger-outline" size="lg" icon="block" onClick={refuse}>Refuser</Btn>
        <Btn variant="primary" size="lg" icon="check" onClick={confirm} disabled={!table}>{table ? 'Confirmer · Table ' + table : 'Choisissez une table'}</Btn>
      </div>}>
      <div className="cash-web-cust">
        <a className="cash-web-tel" href={'tel:' + r.tel}><Icon name="call" />{telText(r.tel)}</a>
        <span><Icon name="event" size={18} />{dayText(r.day)} à {r.at} · {r.n} pers.</span>
        {r.zone && <span><Icon name="deck" size={18} />Souhait : {r.zone}</span>}
        {r.note && <span className="cash-web-note"><Icon name="sticky_note_2" size={18} />{r.note}</span>}
      </div>
      {tables.length ? (
        <div className="resa-tables">
          {tables.map(t => {
            const other = taken[t.id];
            return (
              <button key={t.id} type="button" className={cx('resa-table', table === t.id && 'on', other && 'taken', t.zone === wished && 'wished')} onClick={() => setTable(t.id)} aria-pressed={table === t.id}>
                <b>{t.id}</b><small>{zoneName(t.zone)} · {t.seats} pl.</small>
                {other && <small className="warn-ink">{other.name} à {other.at}</small>}
              </button>
            );
          })}
        </div>
      ) : <p className="muted">Aucune table dans le plan de salle : ajoutez-les dans le back-office (Salle).</p>}
      {clash && <p className="resa-clash"><Icon name="warning" size={18} />Table {table} déjà réservée pour {clash.name} à {clash.at}. Confirmez seulement si c’est voulu.</p>}
    </Sheet>
  );
}

/** an event request: every detail, what was agreed on the phone, then confirm or refuse */
export function EventSheet({ e, onClose }: { e: EventReq; onClose: () => void }) {
  const [note, setNote] = useState(e.staffNote || '');
  const done = (fn: typeof confirmEvent, msg: string) => { getStore().update(fn(e.id, note), { onDone: () => toast(msg) }); onClose(); };
  return (
    <Sheet title={'Événement · ' + e.type} sub={'Appelez le client : date, espace, menu et devis'} onClose={onClose} width="wide"
      foot={<div className="cash-web-foot">
        <Btn variant="danger-outline" size="lg" icon="block" onClick={() => done(refuseEvent, 'Demande refusée')}>Refuser</Btn>
        <Btn variant="primary" size="lg" icon="check" onClick={() => done(confirmEvent, 'Événement confirmé')}>Confirmer l’événement</Btn>
      </div>}>
      <div className="cash-web-cust">
        <a className="cash-web-tel" href={'tel:' + e.tel}><Icon name="call" />{telText(e.tel)}</a>
        <span><Icon name="person" size={18} />{e.name}</span>
        <span><Icon name="event" size={18} />{dayText(e.day)} · {e.guests} invités</span>
        <span><Icon name="deck" size={18} />{e.space}</span>
        {e.notes && <span className="cash-web-note"><Icon name="sticky_note_2" size={18} />{e.notes}</span>}
      </div>
      <label className="field">Ce qui a été convenu
        <textarea className="input" rows={3} maxLength={500} value={note} onChange={x => setNote(x.target.value)} placeholder="Ex. : devis 450 000 F, menu braisé, acompte samedi" />
      </label>
    </Sheet>
  );
}

/** one of today's bookings: seated, no-show or cancelled */
export function TodaySheet({ r, onClose }: { r: Resa; onClose: () => void }) {
  const set = (s: 'seated' | 'noshow' | 'cancelled' | 'upcoming') => { getStore().update(setResaStatus(r.id, s)); onClose(); };
  return (
    <Sheet title={r.at + ' · ' + r.name} sub={r.n + ' pers. · Table ' + r.table} onClose={onClose}
      foot={<div className="cash-web-foot">
        <Btn variant="outline" size="lg" onClick={() => set('noshow')}>Absents</Btn>
        <Btn variant="danger-outline" size="lg" onClick={() => set('cancelled')}>Annulée</Btn>
        <Btn variant="primary" size="lg" icon="check" onClick={() => set(r.status === 'seated' ? 'upcoming' : 'seated')}>{r.status === 'seated' ? 'Pas encore installés' : 'Installés'}</Btn>
      </div>}>
      <div className="cash-web-cust">
        <a className="cash-web-tel" href={'tel:' + r.tel}><Icon name="call" />{telText(r.tel)}</a>
        {r.note && <span className="cash-web-note"><Icon name="sticky_note_2" size={18} />{r.note}</span>}
      </div>
    </Sheet>
  );
}
