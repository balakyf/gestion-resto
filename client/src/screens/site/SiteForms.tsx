// The table booking form and the private event form. Both send a request (/api/site/booking, /api/site/event) that
// rings the till; the cashier calls back. After sending, a « Demande envoyée » card; the name and phone stay on
// the phone for the next time.
import { useState } from 'react';
import { api } from '../../lib/api';
import { cx } from '../../ui/ui';
import { BOOKING, EVENTS } from './content';
import { Photo, telHref } from './bits';
import { BOOK_ZONES, EVENT_SPACES, MAX_PEOPLE, bookDays, bookTimes, bookingError, dayLabel, eventDays, eventError, lomeNow } from './siteRules';
import type { SiteData } from './Site';

const ME = 'av.site.me';
function loadMe(): { name: string; tel: string } {
  try { const v = JSON.parse(localStorage.getItem(ME) || '{}'); return { name: String(v.name || ''), tel: String(v.tel || '') }; } catch { return { name: '', tel: '' }; }
}
const saveMe = (name: string, tel: string) => { try { localStorage.setItem(ME, JSON.stringify({ name, tel })); } catch { /* private mode */ } };
const send = async (url: string, body: object): Promise<string> => {
  const r = await api('POST', url, body);
  return r.status === 200 && r.data?.id ? '' : (r.data && r.data.error) || 'Demande non envoyée : vérifiez le réseau et réessayez.';
};

export function BookingForm({ data, phone, zone, onZone }: { data: SiteData | null; phone: string; zone: string; onZone: (z: string) => void }) {
  const me = loadMe();
  const [f, setF] = useState({ day: '', at: '', n: 2, name: me.name, tel: me.tel });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<typeof f | null>(null);
  const { today, nowMin } = lomeNow();
  const days = data ? bookDays(data.hours.days, today, 60, nowMin) : [];
  const times = f.day ? bookTimes(f.day, today, nowMin) : [];
  const set = (k: keyof typeof f, v: string | number) => { setF(x => ({ ...x, [k]: v, ...(k === 'day' ? { at: '' } : {}) })); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !data) return;
    const bad = bookingError(f, { days: data.hours.days, today, nowMin });
    if (bad) return setErr(bad);
    setBusy(true);
    const r = await send('/api/site/booking', { ...f, zone: BOOK_ZONES.includes(zone) ? zone : BOOK_ZONES[0] });
    setBusy(false);
    if (r) return setErr(r);
    saveMe(f.name.trim(), f.tel.trim());
    setSent(f);
  };
  return (
    <section id="reserver" className="site-wrap site-section top0">
      <div className="site-panel">
        <Photo name={BOOKING.photo} className="fill" alt="Table dressée" />
        <div className="site-panel-body">
          <div className="site-col tight">
            <h2 className="site-h2s">Réserver <span className="site-script">votre table</span></h2>
            <span className="site-muted">{BOOKING.text}{phone && <> Plus simple ? Appelez le <a href={telHref(phone)}>{phone}</a>.</>}</span>
          </div>
          {sent ? (
            <div className="site-done">
              <span className="site-kicker green">Demande envoyée</span>
              <strong>Merci {sent.name.trim()}, on vous rappelle !</strong>
              <span>{sent.n} pers. · {zone} · {dayLabel(sent.day)} à {sent.at}.</span>
              <button type="button" className="site-btn ghost sm" onClick={() => { setSent(null); setF(x => ({ ...x, day: '', at: '' })); }}>Modifier</button>
            </div>
          ) : (
            <form className="site-form" onSubmit={e => void submit(e)}>
              <div className="site-chips">
                {BOOK_ZONES.map(z => <button key={z} type="button" className={cx(zone === z && 'on')} onClick={() => onZone(z)}>{z}</button>)}
              </div>
              <div className="site-fields three">
                <label>Date
                  <select value={f.day} onChange={e => set('day', e.target.value)} disabled={!data}>
                    <option value="">Choisir…</option>
                    {days.map(d => <option key={d} value={d}>{d === today ? 'Aujourd’hui' : dayLabel(d)}</option>)}
                  </select>
                </label>
                <label>Heure
                  <select value={f.at} onChange={e => set('at', e.target.value)} disabled={!f.day}>
                    <option value="">{f.day && !times.length ? 'Complet' : '—'}</option>
                    {times.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                <label>Personnes
                  <select value={f.n} onChange={e => set('n', Number(e.target.value))}>
                    {Array.from({ length: MAX_PEOPLE }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </label>
              </div>
              <div className="site-fields two">
                <input value={f.name} maxLength={40} onChange={e => set('name', e.target.value)} placeholder="Votre nom" autoComplete="name" />
                <input type="tel" value={f.tel} maxLength={20} onChange={e => set('tel', e.target.value)} placeholder="Téléphone (8 chiffres)" autoComplete="tel" inputMode="tel" />
              </div>
              {err && <span className="site-err">{err}</span>}
              <button type="submit" className="site-btn orange block" disabled={busy || !data}>{busy ? 'Envoi…' : 'Demander une table'}</button>
              <span className="site-muted small">Plus de 8 personnes ? <a href="#evenements" className="orange b">Organisez un événement</a>.</span>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}

export function EventForm({ phone, space, onSpace }: { phone: string; space: string; onSpace: (s: string) => void }) {
  const me = loadMe();
  const [type, setType] = useState(EVENTS.types[0].name);
  const [f, setF] = useState({ day: '', guests: '30', name: me.name, tel: me.tel, notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | { type: string; space: string; day: string; guests: number; name: string; tel: string }>(null);
  const { today } = lomeNow();
  const { min, max } = eventDays(today);
  const sp = EVENT_SPACES.includes(space) ? space : EVENT_SPACES[0];
  const set = (k: keyof typeof f, v: string) => { setF(x => ({ ...x, [k]: v })); setErr(''); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const body = { type, day: f.day, space: sp, guests: parseInt(f.guests, 10) || 0, name: f.name, tel: f.tel, notes: f.notes.trim() };
    const bad = eventError(body, today);
    if (bad) return setErr(bad);
    setBusy(true);
    const r = await send('/api/site/event', body);
    setBusy(false);
    if (r) return setErr(r);
    saveMe(f.name.trim(), f.tel.trim());
    setSent({ ...body, name: f.name.trim(), tel: f.tel.trim() });
  };
  return (
    <section id="evenements" className="site-band green">
      <div className="site-wrap site-section">
        <div className="site-head-row">
          <div className="site-title"><span className="site-kicker">Événements privés</span><h2>Votre fête, <span className="site-script">chez nous</span></h2></div>
          <p className="site-lead">{EVENTS.text}</p>
        </div>
        <div className="site-grid four site-types">
          {EVENTS.types.map(t => (
            <button key={t.name} type="button" className={cx('site-type', type === t.name && 'on')} onClick={() => { setType(t.name); setErr(''); }} aria-pressed={type === t.name}>
              <Photo name={t.photo} className="r14 ratio-1610" alt="" />
              <span className="site-col tight"><b>{t.name}</b><small>{t.note}</small></span>
            </button>
          ))}
        </div>
        <div className="site-panel ev">
          <div className="site-ev-side">
            <span className="site-kicker gold">Votre demande</span>
            <strong>{type} · {f.guests || '…'} invités</strong>
            <span>{sp}. Nous vous rappelons sous 24 h avec les disponibilités, un menu et un devis.</span>
            {phone && <div className="site-ev-call"><span>Pressé ? Appelez-nous</span><a href={telHref(phone)}>{phone}</a></div>}
          </div>
          {sent ? (
            <div className="site-done plain">
              <span className="site-kicker green">Demande envoyée</span>
              <strong>Merci {sent.name}, on s’en occupe !</strong>
              <span>{sent.type} pour {sent.guests} personnes — {sent.space}, {dayLabel(sent.day)}. Nous vous rappelons au {sent.tel} sous 24 h.</span>
              <button type="button" className="site-btn ghost sm" onClick={() => { setSent(null); setF(x => ({ ...x, notes: '' })); }}>Nouvelle demande</button>
            </div>
          ) : (
            <form className="site-form pad" onSubmit={e => void submit(e)}>
              <div className="site-fields two">
                <label>Date<input type="date" value={f.day} min={min} max={max} onChange={e => set('day', e.target.value)} /></label>
                <label>Espace
                  <select value={sp} onChange={e => onSpace(e.target.value)}>{EVENT_SPACES.map(s => <option key={s} value={s}>{s}</option>)}</select>
                </label>
              </div>
              <label>Nombre d’invités
                <input inputMode="numeric" value={f.guests} maxLength={3} onChange={e => set('guests', e.target.value.replace(/\D/g, ''))} placeholder="Entre 9 et 500" />
              </label>
              <div className="site-fields two">
                <input value={f.name} maxLength={40} onChange={e => set('name', e.target.value)} placeholder="Nom" autoComplete="name" />
                <input type="tel" value={f.tel} maxLength={20} onChange={e => set('tel', e.target.value)} placeholder="Téléphone" autoComplete="tel" inputMode="tel" />
              </div>
              <textarea rows={3} maxLength={500} value={f.notes} onChange={e => set('notes', e.target.value)} placeholder="Menu souhaité, musique, décoration, gâteau…" />
              {err && <span className="site-err">{err}</span>}
              <button type="submit" className="site-btn orange block" disabled={busy}>{busy ? 'Envoi…' : 'Envoyer ma demande'}</button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
