// Dépenses: what the restaurant pays out, from the till or the bank, by category, with a photo of the receipt.
// They are the charges of the profit and loss statement in Ventes & rapports.
import { useEffect, useRef, useState } from 'react';
import { money, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { businessDay, dayLabel } from '../../lib/reports';
import { EXP_CATS, SRC_LABEL, cancelExpense, expCatName, fetchExpenses, newExpenseId, photoUrl, saveExpense, shrinkPhoto, type Expense } from '../../lib/expenses';
import { Btn, Chip, Empty, ErrorLine, Field, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';

const monthOf = (day: string) => day.slice(0, 7);
const shiftMonth = (m: string, n: number) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const lastDay = (m: string) => { const [y, mm] = m.split('-').map(Number); return m + '-' + String(new Date(y, mm, 0).getDate()).padStart(2, '0'); };
const monthName = (m: string) => { const [y, mm] = m.split('-').map(Number); return new Date(y, mm - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }); };

export function Expenses() {
  const today = businessDay();
  const [month, setMonth] = useState(monthOf(today));
  const [list, setList] = useState<Expense[] | null>(null);
  const [err, setErr] = useState('');
  const [cat, setCat] = useState('all');
  const [sheet, setSheet] = useState<'new' | Expense | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let gone = false;
    setList(null); setErr('');
    fetchExpenses(month + '-01', lastDay(month)).then(r => { if (!gone) setList(r.expenses); }, e => { if (!gone) setErr(e.message); });
    return () => { gone = true; };
  }, [month, tick]);

  const ok = (list || []).filter(e => e.status === 'ok');
  const byCat = (id: string) => ok.filter(e => e.cat === id).reduce((s, e) => s + e.amount, 0);
  const total = ok.reduce((s, e) => s + e.amount, 0);
  const chips = [['all', 'Tout', total] as const, ...EXP_CATS.map(([id, name]) => [id, name, byCat(id)] as const)].filter(c => c[0] === 'all' || c[2] > 0 || c[0] === cat);
  const rows = (list || []).filter(e => cat === 'all' || e.cat === cat);
  const fromTill = ok.filter(e => e.src === 'caisse').reduce((s, e) => s + e.amount, 0);

  const onSaved = (e: Expense) => {
    setSheet(null);
    toast('Dépense de ' + money(e.amount) + ' enregistrée' + (e.src === 'caisse' ? ' · sortie du tiroir de caisse' : ''));
    if (monthOf(e.day) !== month) setMonth(monthOf(e.day)); else setTick(t => t + 1);
  };

  return (
    <div className="exp">
      <div className="rep-bar">
        <div className="exp-month">
          <button type="button" className="icon-btn" aria-label="Mois précédent" onClick={() => setMonth(m => shiftMonth(m, -1))}><Icon name="chevron_left" /></button>
          <b>{monthName(month)}</b>
          <button type="button" className="icon-btn" aria-label="Mois suivant" disabled={month >= monthOf(today)} onClick={() => setMonth(m => shiftMonth(m, 1))}><Icon name="chevron_right" /></button>
        </div>
        {list && <span className="muted rep-range">{plural(ok.length, 'dépense', 'dépenses')} · dont {money(fromTill)} sortis de la caisse</span>}
        <div className="rep-exports"><Btn variant="primary" size="sm" icon="add" onClick={() => setSheet('new')}>Nouvelle dépense</Btn></div>
      </div>

      {list && (
        <div className="exp-chips">
          {chips.map(([id, name, amt]) => (
            <button key={id} type="button" className={cx('exp-chip', cat === id && 'on')} aria-pressed={cat === id} onClick={() => setCat(id)}>
              <span>{name}</span><b className="tnum">{money(amt)}</b>
            </button>
          ))}
        </div>
      )}

      <section className="card exp-table">
        {err ? <Empty icon="cloud_off" title="Dépenses indisponibles" action={<Btn variant="outline" size="sm" onClick={() => setTick(t => t + 1)}>Réessayer</Btn>}>{err}</Empty>
          : !list ? <Empty small icon="hourglass_top" title="Chargement…" />
          : !rows.length ? <Empty icon="receipt_long" title={cat === 'all' ? 'Aucune dépense en ' + monthName(month) : 'Aucune dépense dans cette catégorie'} action={<Btn variant="outline" size="sm" icon="add" onClick={() => setSheet('new')}>Nouvelle dépense</Btn>}>Marché, gaz, factures, entretien, avances sur salaire : chaque sortie d’argent saisie ici entre dans le compte de résultat.</Empty>
          : (
            <>
              <div className="exp-row head"><span>Date</span><span>Libellé</span><span>Catégorie</span><span>Payé depuis</span><span>Saisi par</span><span className="n">Montant</span></div>
              {rows.map(e => (
                <button key={e.id} type="button" className={cx('exp-row', e.status === 'cancelled' && 'off')} onClick={() => setSheet(e)}>
                  <span className="muted">{e.day === today ? 'Aujourd’hui' : dayLabel(e.day, { day: 'numeric', month: 'short' })}</span>
                  <span className="exp-label"><b className="ellipsis">{e.label}</b>{e.photo && <Icon name="photo_camera" className="faint" />}{e.status === 'cancelled' && <span className="pill gray">Annulée</span>}</span>
                  <span className="muted ellipsis">{expCatName(e.cat)}</span>
                  <span className="exp-src"><Icon name={SRC_LABEL[e.src]?.[1] || 'payments'} className="faint" />{SRC_LABEL[e.src]?.[0] || e.src}</span>
                  <span className="muted ellipsis">{e.who}</span>
                  <b className="n tnum">{money(e.amount)}</b>
                </button>
              ))}
              <div className="exp-foot"><span className="muted">Total {cat === 'all' ? 'du mois' : expCatName(cat).toLowerCase()}, dépenses annulées exclues</span><b className="tnum">{money(cat === 'all' ? total : byCat(cat))}</b></div>
            </>
          )}
      </section>

      {sheet === 'new' && <NewExpenseSheet today={today} defaultCat={cat === 'all' ? 'achats' : cat} onClose={() => setSheet(null)} onSaved={onSaved} />}
      {sheet && sheet !== 'new' && <ExpenseSheet e={sheet} onClose={() => setSheet(null)} onChanged={() => { setSheet(null); setTick(t => t + 1); }} />}
    </div>
  );
}

function NewExpenseSheet({ today, defaultCat, onClose, onSaved }: { today: string; defaultCat: string; onClose: () => void; onSaved: (e: Expense) => void }) {
  const [id] = useState(newExpenseId);
  const [amt, setAmt] = useState('');
  const [label, setLabel] = useState('');
  const [cat, setCat] = useState(defaultCat);
  const [day, setDay] = useState(today);
  const [src, setSrc] = useState<'caisse' | 'banque'>('caisse');
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const amount = parseInt(amt.replace(/\D/g, '') || '0', 10);

  const pickPhoto = async (f: File | undefined) => {
    if (!f) return;
    try { setPhoto(await shrinkPhoto(f)); setErr(''); } catch { setErr('Photo illisible : reprenez-la.'); }
  };
  const save = async () => {
    if (!amount) return setErr('Indiquez le montant.');
    if (!label.trim()) return setErr('Indiquez à quoi correspond la dépense.');
    setBusy(true); setErr('');
    try { onSaved(await saveExpense({ id, day, cat, label: label.trim(), amount, src, note: note.trim(), photo })); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <Sheet title="Nouvelle dépense" sub="Elle entre dans les charges du compte de résultat" onClose={onClose}
      foot={<Btn variant="primary" size="lg" block onClick={save} disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer la dépense' + (amount ? ' · ' + money(amount) : '')}</Btn>}>
      <div className="exp-form">
        <div className="exp-form-top">
          <Field label="Montant (F)"><TextInput inputMode="numeric" placeholder="0" value={amt} autoFocus onChange={e => { setAmt(e.target.value.replace(/[^\d\s]/g, '')); setErr(''); }} className="exp-amt tnum" /></Field>
          <Field label="Libellé"><TextInput placeholder="ex. Marché · tomates et piment" value={label} maxLength={160} onChange={e => { setLabel(e.target.value); setErr(''); }} /></Field>
        </div>
        <div className="field" role="group" aria-labelledby="exp-cat-l">
          <span id="exp-cat-l">Catégorie</span>
          <div className="row-gap">{EXP_CATS.map(([cid, name]) => <Chip key={cid} on={cat === cid} onClick={() => setCat(cid)}>{name}</Chip>)}</div>
        </div>
        <div className="exp-form-top">
          <div className="field" role="group" aria-labelledby="exp-src-l">
            <span id="exp-src-l">Payé depuis</span>
            <Seg value={src} onChange={setSrc} options={[['caisse', 'Tiroir de caisse'], ['banque', 'Banque']]} />
            <span className="hint">{src === 'caisse' ? 'L’argent sort du tiroir : la caisse doit être ouverte.' : 'Virement, chèque ou carte de l’établissement.'}</span>
          </div>
          <Field label="Date"><TextInput type="date" value={day} max={today} onChange={e => e.target.value && setDay(e.target.value)} /></Field>
        </div>
        <div className="field">
          <span>Photo du reçu <span className="hint">facultatif</span></span>
          <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={e => { void pickPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          {photo ? (
            <div className="exp-photo">
              <img src={photo} alt="Reçu" />
              <div className="row-gap"><Btn variant="outline" size="sm" icon="photo_camera" onClick={() => file.current?.click()}>Reprendre</Btn><Btn variant="ghost" size="sm" icon="delete" onClick={() => setPhoto(null)}>Retirer</Btn></div>
            </div>
          ) : (
            <button type="button" className="exp-drop" onClick={() => file.current?.click()}><Icon name="photo_camera" />Prendre en photo ou choisir une image du reçu</button>
          )}
        </div>
        <Field label="Note" hint="facultatif"><TextInput placeholder="ex. fournisseur, numéro de facture" value={note} maxLength={500} onChange={e => setNote(e.target.value)} /></Field>
        <ErrorLine>{err}</ErrorLine>
      </div>
    </Sheet>
  );
}

function ExpenseSheet({ e, onClose, onChanged }: { e: Expense; onClose: () => void; onChanged: () => void }) {
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const off = e.status === 'cancelled';
  const cancel = async () => {
    if (!reason.trim()) return setErr('Indiquez le motif de l’annulation.');
    setBusy(true); setErr('');
    try { await cancelExpense(e.id, reason.trim()); toast('Dépense annulée'); onChanged(); }
    catch (x) { setErr((x as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <Sheet title={e.label} sub={dayLabel(e.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} onClose={onClose}
      foot={off ? undefined : asking
        ? <div className="row-gap exp-cancel"><Btn variant="ghost" onClick={() => { setAsking(false); setErr(''); }}>Garder</Btn><Btn variant="danger" onClick={cancel} disabled={busy}>{busy ? 'Annulation…' : 'Annuler la dépense'}</Btn></div>
        : <Btn variant="danger-outline" icon="block" onClick={() => setAsking(true)}>Annuler cette dépense</Btn>}>
      <div className="exp-form">
        {off && <div className="exp-off"><Icon name="block" />Annulée{e.cancelledBy ? ' par ' + e.cancelledBy : ''}{e.cancelReason ? ' · ' + e.cancelReason : ''}</div>}
        <div className="exp-facts">
          <div><span>Montant</span><b className="tnum">{money(e.amount)}</b></div>
          <div><span>Catégorie</span><b>{expCatName(e.cat)}</b></div>
          <div><span>Payé depuis</span><b>{SRC_LABEL[e.src]?.[0] || e.src}</b></div>
          <div><span>Saisi par</span><b>{e.who || '—'}</b></div>
        </div>
        {e.note && <p className="muted">{e.note}</p>}
        {e.photo ? <a className="exp-photo big" href={photoUrl(e.id)} target="_blank" rel="noreferrer"><img src={photoUrl(e.id)} alt={'Reçu · ' + e.label} /></a> : <p className="faint small">Pas de photo du reçu.</p>}
        {asking && !off && (
          <Field label="Motif de l’annulation" hint={e.src === 'caisse' ? 'Si la dépense est sortie du tiroir, l’argent y est compté à nouveau.' : undefined}>
            <TextInput autoFocus placeholder="ex. saisie en double" value={reason} onChange={x => { setReason(x.target.value); setErr(''); }} />
          </Field>
        )}
        <ErrorLine>{err}</ErrorLine>
      </div>
    </Sheet>
  );
}
