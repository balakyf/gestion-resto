// The delivery page's own parts (the main address): the form sent with the basket, and the status of the
// customer's orders. The menu and the basket are the QR menu's (QrMenu.tsx, mode « delivery »).
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { fmt, hm } from '../../lib/format';
import { toast } from '../../lib/toast';
import type { Hours } from '../../lib/types';
import { Icon, cx } from '../../ui/ui';
import { LABEL, STEPS, closedText, isFinal, keepOrders, stepOf, telDigits, type Saved, type WebStatus } from './deliveryRules';

const F = (n: number) => fmt(n) + ' F';
const ORDERS = 'av.online.orders', ME = 'av.online.me';

export interface OnlineInfo { open: boolean; reason: 'hours' | 'paused' | null; hours: Hours; phone: string }
interface Me { name: string; tel: string; addr: string; landmark: string }
interface StatusLine { name: string; qty: number; unit: number; detail: string; skipped: boolean }
interface Status { status: WebStatus; fee: number | null; total: number | null; lines: StatusLine[]; phone: string }

export function loadSaved(): Saved[] {
  try { return keepOrders(JSON.parse(localStorage.getItem(ORDERS) || '[]'), Date.now()); } catch { return []; }
}
function saveSaved(list: Saved[]): void { try { localStorage.setItem(ORDERS, JSON.stringify(keepOrders(list, Date.now()))); } catch { /* private mode */ } }
function loadMe(): Me {
  try { const v = JSON.parse(localStorage.getItem(ME) || '{}'); return { name: String(v.name || ''), tel: String(v.tel || ''), addr: String(v.addr || ''), landmark: String(v.landmark || '') }; } catch { return { name: '', tel: '', addr: '', landmark: '' }; }
}

/** the closed message, in place of the send button; the menu stays readable */
export function ClosedNote({ info }: { info: OnlineInfo }) {
  return <p className="qr-closed"><Icon name="schedule" size={18} />{closedText(info.reason, info.hours)}</p>;
}

export function PhoneLink({ phone }: { phone: string }) {
  if (!phone) return null;
  return <a className="qr-phone" href={'tel:' + phone.replace(/[^\d+]/g, '')}><Icon name="call" size={18} />{phone}</a>;
}

/** name, phone, address, landmark and note, then the send button */
export function DeliveryForm({ lines, total, info, onSent, onRefresh }: {
  lines: { id: string; qty: number; sel: Record<number, number[]>; note: string }[]; total: number; info: OnlineInfo | null;
  onSent: () => void; onRefresh: () => void;
}) {
  const [me, setMe] = useState<Me>(loadMe);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Me) => (e: React.ChangeEvent<HTMLInputElement>) => setMe({ ...me, [k]: e.target.value });

  const send = async () => {
    if (busy || !lines.length) return;
    if (!me.name.trim()) return toast('Indiquez votre nom.', true);
    if (!/^\d{8}$/.test(telDigits(me.tel))) return toast('Indiquez un numéro de téléphone à 8 chiffres.', true);
    if (!me.addr.trim()) return toast('Indiquez votre quartier et votre rue.', true);
    setBusy(true);
    const body = { lines, name: me.name.trim(), tel: me.tel.trim(), addr: me.addr.trim(), landmark: me.landmark.trim(), note: note.trim() };
    const r = await api('POST', '/api/online/order', body);
    setBusy(false);
    if (r.status !== 200 || !r.data?.id) {
      toast((r.data && r.data.error) || 'Commande non envoyée : vérifiez le réseau et réessayez', true);
      if (r.status === 400 || r.status === 409) onRefresh();
      return;
    }
    try { localStorage.setItem(ME, JSON.stringify({ name: body.name, tel: body.tel, addr: body.addr, landmark: body.landmark })); } catch { /* private mode */ }
    saveSaved([{ id: r.data.id, at: Date.now() }, ...loadSaved()]);
    setNote('');
    onSent();
  };

  return (
    <>
      <div className="qr-card qr-form">
        <label className="qr-field">Nom
          <input className="input" value={me.name} maxLength={40} onChange={set('name')} placeholder="Votre nom" autoComplete="name" />
        </label>
        <label className="qr-field">Téléphone
          <input className="input" value={me.tel} maxLength={20} onChange={set('tel')} placeholder="90 12 34 56" inputMode="tel" autoComplete="tel" />
        </label>
        <label className="qr-field">Quartier et rue
          <input className="input" value={me.addr} maxLength={120} onChange={set('addr')} placeholder="Ex. : Bè Kpota, rue de la pharmacie" autoComplete="street-address" />
        </label>
        <label className="qr-field">Repère (facultatif)
          <input className="input" value={me.landmark} maxLength={120} onChange={set('landmark')} placeholder="Ex. : portail bleu en face de l’école" />
        </label>
        <label className="qr-field">Note pour la commande (facultatif)
          <input className="input" value={note} maxLength={300} onChange={e => setNote(e.target.value)} placeholder="Ex. : appeler en arrivant" />
        </label>
      </div>
      <div className="qr-card qr-summary">
        <div className="qr-sline"><span className="grow">Sous-total</span><b className="tnum">{F(total)}</b></div>
        <div className="qr-sline"><span className="grow">Frais de livraison : confirmés par téléphone</span></div>
        <div className="qr-sline"><span className="grow">Paiement en espèces au livreur</span><Icon name="payments" size={18} /></div>
      </div>
      {info && !info.open ? <ClosedNote info={info} /> : (
        <div className="qr-sendbar">
          <span className="grow"><small className="faint">Sous-total</small><b className="tnum">{F(total)}</b></span>
          <button type="button" className="qr-btn dark" onClick={() => void send()} disabled={busy}><Icon name="send" />{busy ? 'Envoi…' : 'Envoyer la commande'}</button>
        </div>
      )}
    </>
  );
}

/** where the customer's orders stand; asks again every 15 seconds while the page is in front, until each is over */
export function DeliveryStatus({ phone, onMenu }: { phone: string; onMenu: () => void }) {
  const [saved, setSaved] = useState<Saved[]>(loadSaved);
  const [states, setStates] = useState<Record<string, Status>>({});

  const poll = useCallback(async () => {
    const next: Record<string, Status> = { ...states };
    const gone: string[] = [];
    for (const o of saved) {
      if (next[o.id] && isFinal(next[o.id].status)) continue;
      const r = await api('GET', '/api/online/status?id=' + encodeURIComponent(o.id));
      if (r.status === 200 && r.data) next[o.id] = r.data;
      else if (r.status === 404) gone.push(o.id);
    }
    setStates(next);
    if (gone.length) { const keep = saved.filter(o => !gone.includes(o.id)); setSaved(keep); saveSaved(keep); }
  }, [saved, states]);

  const done = saved.every(o => states[o.id] && isFinal(states[o.id].status));
  useEffect(() => {
    void poll();
    if (done) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void poll(); }, 15000);
    return () => clearInterval(t);
  }, [saved.map(o => o.id).join(','), done]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!saved.length) return <div className="qr-empty"><p>Aucune commande en cours.</p><button type="button" className="qr-btn dark" onClick={onMenu}>Voir la carte</button></div>;
  return <>{saved.map(o => <WebCard key={o.id} o={o} s={states[o.id]} phone={phone} />)}</>;
}

function WebCard({ o, s, phone }: { o: Saved; s: Status | undefined; phone: string }) {
  const st = s?.status || 'waiting', step = stepOf(st), tel = s?.phone || phone;
  const title = st === 'waiting' ? 'Commande envoyée. Nous vous appelons pour confirmer.'
    : st === 'refused' ? 'Nous n’avons pas pu confirmer votre commande.' + (tel ? ' Appelez-nous au ' + tel + '.' : '')
    : LABEL[st];
  const kept = (s?.lines || []).filter(l => !l.skipped).reduce((a, l) => a + l.qty * l.unit, 0);
  return (
    <div className="qr-card qr-sent">
      <div className="qr-sent-head">
        <h2>{title}</h2>
        <span className="faint">Livraison · envoyée à {hm(o.at)}{s ? ' · ' + LABEL[st] : ''}</span>
      </div>
      {step >= 0 && (
        <ol className="qr-steps">
          {STEPS.map((k, i) => (
            <li key={k} className={cx(i < step && 'done', i === step && 'cur')}>
              <span className="qr-sdot">{i < step || (i === step && st === 'delivered') ? <Icon name="check" size={16} /> : i === step ? <Icon name="more_horiz" size={16} /> : null}</span>{LABEL[k]}
            </li>
          ))}
        </ol>
      )}
      {s && (
        <div className="qr-sent-lines">
          {s.lines.map((l, i) => (
            <div key={i} className={cx('qr-sline', l.skipped && 'off')}>
              <span className="grow"><b>{l.qty} × {l.name}</b>{l.detail && <small>{l.detail}</small>}{l.skipped && <small className="qr-warn">indisponible</small>}</span>
              <span className="tnum">{l.skipped ? '—' : F(l.qty * l.unit)}</span>
            </div>
          ))}
          {s.fee !== null && <div className="qr-sline"><span className="grow">Frais de livraison</span><span className="tnum">{F(s.fee)}</span></div>}
          <div className="qr-sline total"><b className="grow">{s.total !== null ? 'Total à payer' : 'Sous-total'}</b><b className="tnum">{F(s.total !== null ? s.total : kept)}</b></div>
        </div>
      )}
    </div>
  );
}
