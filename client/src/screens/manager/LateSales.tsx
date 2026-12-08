// Sales typed in afterwards (Ventes & rapports): when the till could not record a sale (no internet), the manager
// types it in here with its real date and hour. It becomes a normal ticket, counted on the day it happened.
// Rules and server calls: lib/lateSales.ts. Server: server/src/lateSales.ts.
import { useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { dateFr, hm, money, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { LATE_MAX_DAYS, addLine, cancelLateSale, lateAt, lateProblem, linesTotal, newLateId, saveLateSale, setQty, type LateLine, type LateSale } from '../../lib/lateSales';
import { Btn, Chip, ErrorLine, Field, Icon, Sheet, Stepper, TextInput, cx } from '../../ui/ui';
import { ItemPicker } from './ItemPicker';

/** a calendar date in the restaurant's clock, as the date field wants it */
const isoDay = (ms: number) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const whenLabel = (ms: number) => dateFr(ms, { weekday: 'short', day: 'numeric', month: 'short' }) + ' à ' + hm(ms);

export function LateSaleSheet({ onClose, onSaved }: { onClose: () => void; onSaved: (s: LateSale) => void }) {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(30000);
  const [id] = useState(newLateId);
  const [day, setDay] = useState(() => isoDay(Date.now()));
  const [time, setTime] = useState('');
  const [lines, setLines] = useState<LateLine[]>([]);
  const [w, setW] = useState<string | null>(null);
  const [g, setG] = useState(1);
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const at = lateAt(day, time), total = linesTotal(lines);
  // where the money goes: the drawer of the open till, only if it was already open at that hour
  const sh = st.shift && !st.shift.closed ? st.shift : null;
  const inTill = !!sh && Number.isFinite(at) && at >= (sh.openedAt || 0);

  const save = async () => {
    const p = lateProblem(at, lines, Date.now());
    if (p) return setErr(p);
    setBusy(true); setErr('');
    try { onSaved(await saveLateSale({ id, at, lines, w, g, note: note.trim() })); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Sheet width="wide" title="Ajouter une vente après coup" sub="Une vente que la caisse n’a pas pu enregistrer, par exemple sans internet" onClose={onClose}
      foot={<Btn variant="primary" size="lg" block onClick={save} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer la vente' + (total ? ' · ' + money(total) : '')}</Btn>}>
      <div className="exp-form">
        <div className="late-when">
          <Field label="Date de la vente"><TextInput type="date" value={day} min={isoDay(now - LATE_MAX_DAYS * 86400000)} max={isoDay(now)} onChange={e => { setDay(e.target.value); setErr(''); }} /></Field>
          <Field label="Heure"><TextInput type="time" value={time} onChange={e => { setTime(e.target.value); setErr(''); }} /></Field>
        </div>
        {Number.isFinite(at) && (
          <p className={cx('late-cash small', inTill ? 'ok-ink' : 'muted')}>
            <Icon name={inTill ? 'point_of_sale' : 'info'} />
            {inTill ? 'Pendant la caisse ouverte : l’argent est compté dans son tiroir à la clôture.' : 'Hors caisse : l’argent n’est compté dans aucune caisse, ni ouverte ni clôturée.'}
          </p>
        )}

        <div className="field">
          <span>Articles vendus <span className="hint">prix de la carte</span></span>
          <ItemPicker className="late-pick" onPick={(it, sel, p) => { setLines(l => addLine(l, { id: it.id, name: it.name, sel, detail: p.detail, unit: p.unit, dest: refs.destOf(it.cat) })); setErr(''); }} />
          {lines.length ? (
            <div className="late-lines">
              {lines.map(l => (
                <div key={l.key} className="late-line">
                  <span className="grow">
                    <b className="ellipsis"><i className={cx('dot', l.dest === 'bar' ? 'bar' : 'cui')} />{l.name}</b>
                    {l.detail && <span className="muted small ellipsis">{l.detail}</span>}
                  </span>
                  <Stepper min={0} value={l.qty} label={'Quantité · ' + l.name} onMinus={() => setLines(x => setQty(x, l.key, l.qty - 1))} onPlus={() => setLines(x => setQty(x, l.key, l.qty + 1))} />
                  <b className="tnum late-amt">{money(l.qty * l.unit)}</b>
                </div>
              ))}
              <div className="late-line tot"><span className="grow">Total</span><b className="tnum">{money(total)}</b></div>
            </div>
          ) : <span className="faint small">Aucun article pour l’instant.</span>}
        </div>

        <div className="field" role="group" aria-labelledby="late-w-l">
          <span id="late-w-l">Serveur <span className="hint">facultatif</span></span>
          <div className="chips">
            <Chip size="sm" on={!w} onClick={() => setW(null)}>Aucun</Chip>
            {refs.waiters.filter(p => p.status !== 'suspended').map(p => <Chip key={p.id} size="sm" on={w === p.id} onClick={() => setW(p.id)}>{p.short}</Chip>)}
          </div>
        </div>
        <div className="late-when">
          <div className="field"><span>Couverts</span><Stepper value={g} onMinus={() => setG(x => Math.max(1, x - 1))} onPlus={() => setG(x => Math.min(200, x + 1))} label="Couverts" /></div>
          <Field label="Note" hint="facultatif"><TextInput placeholder="ex. coupure internet, ticket papier n° 12" value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></Field>
        </div>
        <ErrorLine>{err}</ErrorLine>
      </div>
    </Sheet>
  );
}

/** the late sales of the last weeks, each can be cancelled with a reason */
export function LateSalesCard({ sales, onChanged }: { sales: LateSale[]; onChanged: () => void }) {
  const refs = useRefs();
  const [asking, setAsking] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!sales.length) return null;
  const cancel = async (id: string) => {
    if (!reason.trim()) return setErr('Indiquez le motif de l’annulation.');
    setBusy(true); setErr('');
    try { await cancelLateSale(id, reason.trim()); toast('Vente annulée'); setAsking(null); setReason(''); onChanged(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card late-card">
      <div className="card-head"><h3>Ventes ajoutées après coup</h3><span className="faint small">{plural(sales.length, 'vente', 'ventes')} · {LATE_MAX_DAYS} derniers jours</span></div>
      {sales.map(s => {
        const off = s.status === 'cancelled';
        return (
          <div key={s.id} className={cx('late-row', off && 'off')}>
            <div className="late-row-main">
              <span className="lab tnum">{s.ticket ? '#' + s.ticket : ''}</span>
              <span className="grow">
                <b>{whenLabel(s.paidAt)}</b>
                <span className="muted small ellipsis">
                  {s.lines.map(l => l.qty + ' × ' + l.name).join(', ')}
                  {' · ' + (s.shiftId ? 'caisse ouverte' : 'hors caisse') + ' · saisie par ' + s.late.by}
                  {s.w ? ' · ' + (refs.person(s.w)?.short || s.w) : ''}
                  {s.late.note ? ' · ' + s.late.note : ''}
                </span>
                {off && <span className="bad-ink small">Annulée{s.cancelledBy ? ' par ' + s.cancelledBy : ''}{s.cancelReason ? ' · ' + s.cancelReason : ''}</span>}
              </span>
              <b className={cx('tnum', off && 'strike')}>{money(s.total)}</b>
              {!off && asking !== s.id && <Btn variant="danger-ghost" size="sm" onClick={() => { setAsking(s.id); setReason(''); setErr(''); }}>Annuler</Btn>}
            </div>
            {asking === s.id && (
              <div className="late-cancel">
                <TextInput size="sm" autoFocus placeholder="Motif, ex. saisie en double" value={reason} onChange={e => { setReason(e.target.value); setErr(''); }} />
                <Btn variant="ghost" size="sm" onClick={() => { setAsking(null); setErr(''); }}>Garder</Btn>
                <Btn variant="danger" size="sm" disabled={busy} onClick={() => cancel(s.id)}>{busy ? 'Annulation…' : 'Annuler la vente'}</Btn>
                <ErrorLine>{err}</ErrorLine>
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
