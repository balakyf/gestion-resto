// The tablet's dialogs.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, fmt, hm, money, plural } from '../../lib/format';
import { billTotal, billedLines, hasVariant, unitFor } from '../../lib/money';
import { NOTES, orderTitle } from '../../lib/refs';
import type { Item } from '../../lib/types';
import { choiceOut, lineOut, outLabel } from '../../lib/soldout';
import { Avatar, Btn, Chip, ErrorLine, Field, Icon, Sheet, Stepper, TextInput, cx } from '../../ui/ui';
import { alertDone, askBill, bumpLine, confirmQr, refuseQr, createTakeaway, nextOrderId, openTable, removeLine, requestCancel, setGuests, setLineNote, setLineTake } from './actions';

export function GuestsSheet({ tid, mode, me, onClose, onPicked }: { tid: string; mode: 'new' | 'edit'; me: string; onClose: () => void; onPicked: () => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore();
  const o = st.orders[tid], t = refs.tables.find(x => x.id === tid);
  const cur = mode === 'edit' && o ? o.g : 0;
  const pick = (n: number) => {
    if (mode === 'edit') store.update(setGuests(tid, n));
    else {
      if (st.orders[tid]) { toast('Table ' + tid + ' vient d’être prise sur une autre tablette', true); onClose(); return; }
      store.update(openTable(tid, me, n));
    }
    onPicked();
  };
  return (
    <Sheet title={'Table ' + tid + ' · ' + refs.zoneOfTable(tid)} sub={mode === 'edit' ? 'Modifier le nombre de couverts' : (t ? t.seats + ' places · ' : '') + 'combien de personnes ?'} onClose={onClose} width="narrow">
      <div className="guest-grid">
        {Array.from({ length: 12 }, (_, i) => i + 1).map(n => <Chip key={n} on={n === cur} onClick={() => pick(n)}>{String(n)}</Chip>)}
      </div>
    </Sheet>
  );
}

export function InfoSheet({ tid, onClose }: { tid: string; onClose: () => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow();
  const o = st.orders[tid];
  if (!o) return null;
  const w = refs.person(o.w);
  return (
    <Sheet title={'Table ' + tid + ' · ' + refs.zoneOfTable(tid)} onClose={onClose} width="narrow" foot={<Btn variant="soft" size="lg" onClick={onClose}>Fermer</Btn>}>
      <div className="info-waiter">
        <Avatar ini={w?.ini || '?'} />
        <div className="grow"><b>{w?.name || 'Sans serveur'}</b><small className="muted">{plural(o.g, 'couvert', 'couverts')} · ouverte à {hm(o.at)} · {ago(o.at, now)}</small></div>
        <b className="tnum">{money(billTotal(o))}</b>
      </div>
      {o.bill && <span className="pill bill" style={{ alignSelf: 'flex-start' }}><Icon name="receipt_long" size={16} />Addition demandée</span>}
      <div className="info-lines">
        {o.lines.filter(l => l.status !== 'draft').map(l => <div key={l.uid} className="kv"><span>{l.qty} × {l.name}</span><span className="tnum muted">{fmt(l.qty * l.unit)}</span></div>)}
      </div>
      <p className="faint info-rule"><Icon name="lock" size={18} />Seuls {w?.short || 'ce serveur'} et le manager peuvent modifier cette table.</p>
    </Sheet>
  );
}

export function NewTakeawaySheet({ me, onClose, onCreated }: { me: string; onClose: () => void; onCreated: (tid: string) => void }) {
  const store = getStore();
  const [name, setName] = useState(''), [tel, setTel] = useState(''), [when, setWhen] = useState('Dès que possible'), [err, setErr] = useState('');
  const n = Date.now(), r = (m: number) => hm(Math.ceil((n + m * 60000) / 300000) * 300000);
  const whens = ['Dès que possible', r(30), r(45), r(60)];
  const create = () => {
    if (!name.trim()) return setErr('Indiquez le nom du client.');
    const id = nextOrderId(store.state, 'take');
    store.update(createTakeaway(id, me, { name: name.trim(), tel: tel.trim(), when: when === 'Dès que possible' ? 'dès que possible' : 'à ' + when }));
    toast('Commande à emporter ' + id + ' créée');
    onCreated(id);
  };
  return (
    <Sheet title="Nouvelle commande à emporter" sub="Le client paie à la caisse au moment du retrait." onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={onClose}>Annuler</Btn><Btn variant="primary" size="lg" icon="add_circle" onClick={create}>Créer et prendre la commande</Btn></>}>
      <div className="form-2">
        <Field label="Nom du client"><TextInput value={name} onChange={e => { setName(e.target.value); setErr(''); }} placeholder="Nom" autoFocus /></Field>
        <Field label="Téléphone (facultatif)"><TextInput value={tel} onChange={e => setTel(e.target.value)} placeholder="Téléphone" inputMode="tel" /></Field>
      </div>
      <Field label="Retrait"><div className="chips">{whens.map(w => <Chip key={w} on={when === w} onClick={() => setWhen(w)}>{w}</Chip>)}</div></Field>
      <ErrorLine>{err}</ErrorLine>
    </Sheet>
  );
}

export function UnavailSheet({ id, me, onClose, onOpen }: { id: string; me: string; onClose: () => void; onOpen: (tid: string) => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore();
  const x = (st.inbox || []).find(y => y.id === id);
  if (!x) return null;
  const o = st.orders[x.table], bar = x.station === 'bar', short = refs.person(me)?.short || '';
  const done = (open: boolean) => { store.update(alertDone(x.id, short, x.table)); if (open) onOpen(x.table); else onClose(); };
  return (
    <Sheet title={'Indisponible · ' + orderTitle(x.table, o)} sub={'Signalé par ' + (x.by || '') + (bar ? ' au bar' : ' en cuisine') + ' à ' + hm(x.at)} onClose={onClose}
      foot={<><Btn variant="soft" size="lg" onClick={() => done(false)}>Client prévenu</Btn>{o && o.w === me && <Btn variant="primary" size="lg" icon="restaurant_menu" onClick={() => done(true)}>Proposer autre chose</Btn>}</>}>
      <div className="unav-lines">{x.lines.map((l, i) => <div key={i} className="unav-line"><Icon name="block" size={20} /><div><b>{l.qty} × {l.name}</b>{l.detail && <small className="muted">{l.detail}</small>}</div></div>)}</div>
      <p className="muted">L’article est retiré de l’addition et de la carte jusqu’à ce que {bar ? 'le bar' : 'la cuisine'} le remette en vente. Prévenez le client et proposez-lui autre chose.</p>
    </Sheet>
  );
}

/** `canTake`: a dish at a table, which the waiter may mark « à emporter » */
export function OptionsSheet({ item: it, canTake, onClose, onAdd }: { item: Item; canTake?: boolean; onClose: () => void; onAdd: (qty: number, detail: string, unit: number, note: string, variant: string | undefined, take: boolean) => void }) {
  const refs = useRefs(), st = useAppState(), now = useNow(15000);
  const dest = refs.destOf(it.cat);
  // a supplement the kitchen took off sale cannot be picked; one picked before it went off is dropped
  const offC = (gi: number, ci: number) => (it.groups[gi].variant ? null : choiceOut(st.menu, it.groups[gi].choices[ci][0], now));
  const [sel0, setSel] = useState<Record<number, number[]>>({});
  const [notes, setNotes] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [qty, setQty] = useState(1);
  const [take, setTake] = useState(false);
  const sel: Record<number, number[]> = {};
  for (const k of Object.keys(sel0)) sel[+k] = sel0[+k].filter(ci => !offC(+k, ci));
  const pick = (gi: number, ci: number) => {
    const g = it.groups[gi], cur = sel[gi] || [];
    if (offC(gi, ci)) return;
    setSel({ ...sel, [gi]: g.multi ? (cur.includes(ci) ? cur.filter(x => x !== ci) : cur.concat(ci)) : (cur.includes(ci) && !g.req ? [] : [ci]) });
  };
  const missing = it.groups.filter((g, gi) => g.req && !(sel[gi] || []).length).map(g => g.label.toLowerCase());
  const r = unitFor(it, sel);
  const add = () => {
    if (missing.length) return;
    onAdd(qty, r.detail, r.unit, notes.concat(text.trim() ? [text.trim()] : []).join(', '), r.variant, canTake ? take : false);
  };
  return (
    <Sheet title={it.name} sub={<span className="opt-sub"><span className="tnum">{(hasVariant(it) ? 'dès ' : '') + money(it.price)}</span><span className={cx('pill', dest === 'cuisine' ? 'cui' : 'bar')}><Icon name={dest === 'cuisine' ? 'skillet' : 'local_bar'} size={16} />{dest === 'cuisine' ? 'Part en cuisine' : 'Part au bar'}</span></span>}
      onClose={onClose} width="wide" headExtra={it.photo ? <span className="opt-photo" style={{ backgroundImage: `url("${it.photo}")` }} /> : undefined}
      foot={<>
        <Stepper value={qty} onMinus={() => setQty(Math.max(1, qty - 1))} onPlus={() => setQty(qty + 1)} label="Quantité" />
        <Btn variant={missing.length ? 'soft' : 'primary'} size="xl" onClick={add} disabled={missing.length > 0}>{missing.length ? 'Choisir : ' + missing.join(', ') : 'Ajouter · ' + money(r.unit * qty)}</Btn>
      </>}>
      {canTake && <TakeChoice take={take} dest={dest} onChange={setTake} />}
      {it.groups.map((g, gi) => {
        const picked = sel[gi] || [];
        return (
          <div key={gi} className="opt-group">
            <div className="opt-head"><b>{g.label}</b><span className={cx(g.req && !picked.length ? 'req' : 'faint')}>{g.multi ? 'Plusieurs choix possibles' : g.req ? 'Obligatoire' : 'Facultatif'}</span></div>
            <div className="chips">
              {g.choices.map((c, ci) => {
                const off = offC(gi, ci);
                return <Chip key={ci} on={picked.includes(ci)} disabled={!!off} className={cx(off && 'chip-off')} onClick={() => pick(gi, ci)} sub={off ? outLabel(off) : g.variant ? money(c[1]) : c[1] ? '+' + fmt(c[1]) : ''}>{c[0]}</Chip>;
              })}
            </div>
          </div>
        );
      })}
      <div className="opt-group">
        <div className="opt-head"><b>Note</b><span className="faint">Facultatif</span></div>
        <div className="chips">{NOTES[dest].map(n => <Chip key={n} size="sm" on={notes.includes(n)} onClick={() => setNotes(notes.includes(n) ? notes.filter(x => x !== n) : notes.concat(n))}>{n}</Chip>)}</div>
        <TextInput size="sm" value={text} onChange={e => setText(e.target.value)} placeholder="Autre précision pour la cuisine ou le bar" />
      </div>
    </Sheet>
  );
}

/** sur place or « à emporter »: the kitchen or bar packs a dish to go for a guest at the table */
function TakeChoice({ take, dest, onChange }: { take: boolean; dest: 'cuisine' | 'bar'; onChange: (take: boolean) => void }) {
  return (
    <div className="opt-group" role="group" aria-label="Service">
      <div className="opt-head"><b>Service</b><span className="faint">{take ? (dest === 'bar' ? 'Le bar l’emballe' : 'La cuisine l’emballe') : 'Servi à table'}</span></div>
      <div className="chips">
        <Chip on={!take} onClick={() => onChange(false)}>Sur place</Chip>
        <Chip on={take} onClick={() => onChange(true)}><Icon name="takeout_dining" size={19} />À emporter</Chip>
      </div>
    </div>
  );
}

export function LineSheet({ tid, uid, onClose }: { tid: string; uid: string; onClose: () => void }) {
  const st = useAppState(), store = getStore();
  const o = st.orders[tid], l = o?.lines.find(x => x.uid === uid);
  const [text, setText] = useState(l?.note || '');
  const [take, setTake] = useState(!!l?.take);
  if (!l || l.status !== 'draft') return null;
  // a takeaway or delivery order is all to go already
  const canTake = !o.kind;
  const save = () => { store.update(setLineNote(tid, uid, text.trim())); if (canTake && take !== !!l.take) store.update(setLineTake(tid, uid, take)); onClose(); };
  const parts = text.split(',').map(x => x.trim()).filter(Boolean);
  const toggle = (n: string) => { const i = parts.indexOf(n); const p = parts.slice(); if (i >= 0) p.splice(i, 1); else p.push(n); setText(p.join(', ')); };
  return (
    <Sheet title={l.name} sub={l.detail || undefined} onClose={onClose}
      foot={<><Btn variant="danger-outline" size="lg" icon="delete" onClick={() => { store.update(removeLine(tid, uid, l)); onClose(); }}>Retirer</Btn><Btn variant="primary" size="lg" onClick={save}>Enregistrer</Btn></>}>
      <div className="kv"><span className="muted">Quantité</span>
        <Stepper value={l.qty} min={0} onMinus={() => store.update(bumpLine(tid, uid, -1, l))} onPlus={() => store.update(bumpLine(tid, uid, 1, l))} label="Quantité" />
      </div>
      <Field label="Note">
        <div className="chips">{NOTES[l.dest].map(n => <Chip key={n} size="sm" on={parts.includes(n)} onClick={() => toggle(n)}>{n}</Chip>)}</div>
        <TextInput size="sm" value={text} onChange={e => setText(e.target.value)} placeholder="Précision pour la cuisine ou le bar" />
      </Field>
      {canTake && <TakeChoice take={take} dest={l.dest} onChange={setTake} />}
    </Sheet>
  );
}

const REASONS = ['Erreur de saisie', 'Le client a changé d’avis', 'Article indisponible', 'Attente trop longue'];
export function CancelSheet({ tid, uid, onClose }: { tid: string; uid: string; onClose: () => void }) {
  const st = useAppState(), store = getStore();
  const [reason, setReason] = useState('');
  const l = st.orders[tid]?.lines.find(x => x.uid === uid);
  if (!l) return null;
  const pending = l.status === 'cancelReq', open = !pending && l.status !== 'cancelled';
  const send = () => { if (!reason) return; store.update(requestCancel(tid, uid, reason)); toast('Demande d’annulation envoyée au manager'); onClose(); };
  return (
    <Sheet title={l.qty + ' × ' + l.name} sub={l.detail || undefined} onClose={onClose} width="narrow"
      foot={open ? <Btn variant="danger" size="lg" icon="admin_panel_settings" disabled={!reason} onClick={send}>Demander au manager</Btn> : <Btn variant="soft" size="lg" onClick={onClose}>Fermer</Btn>}>
      <p className="muted"><Icon name="lock" size={18} style={{ verticalAlign: '-4px', marginRight: 6 }} />Cet article est déjà parti en cuisine ou au bar. Seul le manager peut l’annuler.</p>
      {pending && <div className="note-box warn"><Icon name="hourglass_top" size={19} />Annulation demandée · {l.reason} · en attente du manager.</div>}
      {l.status === 'cancelled' && <div className="note-box bad"><Icon name="block" size={19} />Article annulé{l.reason ? ' · ' + l.reason : ''}.</div>}
      {open && <Field label="Motif"><div className="chips">{REASONS.map(r => <Chip key={r} on={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}</div></Field>}
    </Sheet>
  );
}

export function BillSheet({ tid, onClose, onPrinted, onShow }: { tid: string; onClose: () => void; onPrinted: () => void; onShow: () => void }) {
  const st = useAppState(), store = getStore();
  const o = st.orders[tid];
  if (!o) return null;
  const title = orderTitle(tid, o);
  const nD = o.lines.filter(l => l.status === 'draft').reduce((a, l) => a + l.qty, 0);
  const pend = o.lines.filter(l => l.status === 'sent' || l.status === 'prep').length;
  const n = billedLines(o).reduce((a, l) => a + l.qty, 0);
  const print = () => { if (nD) return; store.update(askBill(tid, 'print')); toast('Addition · ' + title + ' imprimée à la caisse'); onPrinted(); };
  return (
    <Sheet title={'Addition · ' + title} onClose={onClose}>
      <div className="bill-sum"><span className="muted">{plural(n, 'article', 'articles')} · {plural(o.g, 'couvert', 'couverts')}</span><span className="bill-total tnum">{money(billTotal(o))}</span></div>
      {nD > 0 && <div className="note-box bad"><Icon name="error" size={19} />{nD > 1 ? nD + ' articles ne sont pas encore envoyés.' : '1 article n’est pas encore envoyé.'} Envoyez-les ou retirez-les avant de demander l’addition.</div>}
      {!nD && pend > 0 && <div className="note-box warn"><Icon name="schedule" size={19} />{pend > 1 ? pend + ' articles sont' : '1 article est'} encore en préparation. Ils figurent déjà sur l’addition.</div>}
      <div className={cx('bill-choices', nD > 0 && 'blocked')}>
        <button type="button" className="bill-choice" onClick={print} disabled={nD > 0}>
          <Icon name="print" size={30} /><b>Imprimer à la caisse</b><small className="muted">Le ticket sort à l’imprimante de la caisse.</small>
        </button>
        <button type="button" className="bill-choice" onClick={() => { if (!nD) onShow(); }} disabled={nD > 0}>
          <Icon name="tablet" size={30} /><b>Afficher sur la tablette</b><small className="muted">Montrez l’addition au client à table.</small>
        </button>
      </div>
      <p className="faint">Paiement en espèces. L’addition reste à votre nom jusqu’à l’encaissement en caisse.</p>
    </Sheet>
  );
}

/** a QR order sent from a table: the waiter checks it with the customer, leaves out what cannot be served, sends the rest */
export function QrSheet({ id, me, onClose, onSent }: { id: string; me: string; onClose: () => void; onSent: (tid: string) => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore(), now = useNow(15000);
  const x = (st.inbox || []).find(y => y.id === id);
  const [skip, setSkip] = useState<Record<number, boolean>>(() => {
    const k: Record<number, boolean> = {};
    (x?.lines || []).forEach((l, i) => { if (lineOut(st.menu, l)) k[i] = true; });
    return k;
  });
  const [g, setG] = useState(2);
  if (!x || x.status !== 'new') return null;
  const o = st.orders[x.table], other = !!(o && o.w && o.w !== me), free = !o;
  const kept = x.lines.filter((_, i) => !skip[i]), n = kept.reduce((a, l) => a + l.qty, 0), ok = n > 0 && !other;
  const short = refs.person(me)?.short || '';
  const send = () => {
    if (!ok) return;
    const skipped = x.lines.map((_, i) => i).filter(i => skip[i]);
    store.update(confirmQr(x.id, me, short, skipped, g), { onError: () => toast('Commande déjà prise par un autre serveur', true) });
    toast((free ? 'Table ' + x.table + ' est à vous · ' : 'Table ' + x.table + ' · ') + 'commande envoyée en cuisine et au bar');
    onSent(x.table);
  };
  const refuse = () => { store.update(refuseQr(x.id, short)); toast('Commande refusée · passez voir la table'); onClose(); };
  return (
    <Sheet title={'Commande QR · Table ' + x.table + (refs.zoneOfTable(x.table) ? ' · ' + refs.zoneOfTable(x.table) : '')}
      sub={(x.name ? 'De ' + x.name + ' · ' : '') + 'envoyée ' + ago(x.at, now) + (o ? ' · ajoutée à la commande en cours' : '')} onClose={onClose}
      foot={<>
        <Btn variant="danger-outline" size="lg" icon="close" onClick={refuse}>Refuser</Btn>
        <Btn variant={ok ? 'primary' : 'soft'} size="lg" icon="send" disabled={!ok} onClick={send}>{!n ? 'Rien à envoyer' : free ? 'Prendre la table et envoyer' : 'Confirmer et envoyer'}</Btn>
      </>}>
      <div className="qr-lines">
        {x.lines.map((l, i) => {
          const off = !!skip[i], out = lineOut(st.menu, l, now);
          return (
            <button key={i} type="button" className={cx('qr-line', off && 'off')} onClick={() => setSkip(s => ({ ...s, [i]: !off }))} aria-pressed={!off}>
              <span className={cx('qr-check', !off && 'on')}>{!off && <Icon name="check" size={18} />}</span>
              <span className={cx('qr-dot', l.dest === 'bar' ? 'bar' : 'cui')} />
              <span className="grow">
                <b>{l.qty} × {l.name}</b>
                {(l.detail || l.note) && <small className="muted">{[l.detail, l.note && '« ' + l.note + ' »'].filter(Boolean).join(' · ')}</small>}
                {(out || off) && <small className="qr-warn">{out ? (out.name || l.name) + (out.until ? ' pas encore prêt (' + outLabel(out).toLowerCase() + ')' : ' épuisé') + ' · prévenez le client' : 'Retiré · ne partira pas'}</small>}
              </span>
              <span className="tnum">{off ? '—' : fmt(l.qty * (l.unit || 0)) + ' F'}</span>
            </button>
          );
        })}
      </div>
      <div className="kv qr-total"><b>Total envoyé</b><b className="tnum">{money(kept.reduce((a, l) => a + l.qty * (l.unit || 0), 0))}</b></div>
      {other && <p className="qr-note bad"><Icon name="lock" size={18} />Cette table est servie par {refs.person(o!.w)?.short || 'un autre serveur'}. Seul ce serveur peut confirmer.</p>}
      {free && (
        <div className="qr-free">
          <p className="qr-note"><Icon name="info" size={18} />Table libre. En acceptant, vous devenez le serveur de cette table.</p>
          <div className="kv"><span className="muted">Couverts</span><Stepper value={g} onMinus={() => setG(Math.max(1, g - 1))} onPlus={() => setG(g + 1)} label="Couverts" /></div>
        </div>
      )}
    </Sheet>
  );
}
