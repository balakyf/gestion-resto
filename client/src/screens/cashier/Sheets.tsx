// Cashier dialogs: receipt, discount, ticket cancellation, till opening and closing.
import { useState } from 'react';
import { getStore } from '../../lib/store';
import { api } from '../../lib/api';
import { toast } from '../../lib/toast';
import { fmt, hm, money, plural } from '../../lib/format';
import { billLabel, subTotal, type Receipt } from '../../lib/print';
import type { Shift } from '../../lib/types';
import { Btn, Chip, ErrorLine, Field, Icon, PasswordInput, Sheet, TextInput, cx } from '../../ui/ui';
import { DENOMS, billOf, totalOf, type Bill, type TillSums } from './bills';
import { useRefs } from '../../lib/hooks';

export function ReceiptSheet({ b, r, reprint, waiter, onClose }: { b: Bill; r: Receipt; reprint: boolean; waiter: string; onClose: () => void }) {
  const title = reprint ? 'Ticket réimprimé' : b.ticket ? 'Encaissé · ticket imprimé' : 'Encaissement en cours…';
  const to = waiter ? 'à ' + waiter : 'au client';
  const hint = reprint ? 'Copie du ticket n° ' + b.ticket
    : b.method === 'tab' ? 'Mis sur l’ardoise de ' + (b.onTab?.name || '') + ' · faites signer le ticket et rangez-le'
    : b.method === 'momo' || b.method === 'card' ? 'Payé par ' + (b.method === 'momo' ? 'mobile money' : 'carte') + ' · remettez le ticket ' + to
    : b.change ? 'Remettez le ticket et ' + fmt(b.change) + ' F de monnaie ' + to : 'Remettez le ticket ' + to + ' · aucune monnaie à rendre';
  return (
    <Sheet title={billLabel(b.src)} sub={b.ticket ? (b.doc === 'invoice' ? 'Facture' : 'Ticket') + ' n° ' + b.ticket : 'Numéro attribué à l’envoi'} onClose={onClose} width="wide" className="cash-receipt-sheet">
      <div className="cash-receipt">
        <div className="paper">
          <div className="c"><b>{r.name}</b>{r.addr && <span>{r.addr}</span>}{r.site && <span>{r.site}</span>}{r.ids && <span>{r.ids}</span>}</div>
          <hr />
          <div className="r b"><span>{r.doc}</span><span>{r.no}</span></div>
          <div className="r"><span>{r.date}</span><span>{r.table}</span></div>
          <div>{r.who}</div>
          {r.inv && <><div>{r.client}</div><div>{r.clientNif}</div></>}
          <hr />
          {r.lines.map((l, i) => <div key={i}><div className="r"><span>{l.text}</span><span>{l.total}</span></div>{l.detail && <div className="d">{l.detail}</div>}</div>)}
          <hr />
          <div className="r"><span>Sous-total</span><span>{r.sub}</span></div>
          {r.disc && <div className="r"><span>{r.discLabel}</span><span>{r.disc}</span></div>}
          <div className="r b big"><span>TOTAL TTC</span><span>{r.total}</span></div>
          <div className="r"><span>Total HT</span><span>{r.ht}</span></div>
          <div className="r"><span>TVA 18 %</span><span>{r.vat}</span></div>
          {r.pay.map(([a, v], i) => <div key={i} className="r"><span>{a}</span><span>{v}</span></div>)}
          <hr />
          <div className="c">{r.footer}</div>
        </div>
        <div className="side">
          <span className="cash-done-icon ok"><Icon name={b.ticket ? 'print' : 'hourglass_top'} /></span>
          <b>{title}</b>
          <span className="muted">{hint}</span>
          <div className="grow" />
          <Btn variant="primary" size="lg" block onClick={onClose}>Terminé</Btn>
        </div>
      </div>
    </Sheet>
  );
}

const PCTS = [5, 10, 15, 20, 100];
const REASONS = ['Client fidèle', 'Erreur de service', 'Attente trop longue', 'Geste commercial'];

export function DiscountSheet({ b, onClose, onDone }: { b: Bill; onClose: () => void; onDone: () => void }) {
  const store = getStore(), me = store.me!, refs = useRefs();
  const self = me.perms.includes('remise');
  const [user, setUser] = useState(''), [pass, setPass] = useState('');
  const [pct, setPct] = useState<number | null>(null), [reason, setReason] = useState('');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const sub = subTotal(b), cut = pct ? Math.round(sub * pct / 100) : 0;

  const apply = async () => {
    if (busy) return;
    const u = user.trim().toLowerCase();
    if (!self && (!u || !pass)) return setErr('Identifiant et mot de passe du manager requis.');
    if (!pct) return setErr('Choisissez le montant de la remise.');
    if (!reason) return setErr('Choisissez un motif.');
    let by = me.short;
    if (!self) {
      setBusy(true); setErr('');
      const r = await api('POST', '/api/auth/verify', { user: u, password: pass, perm: 'remise' });
      setBusy(false);
      if (r.status !== 200) return setErr((r.data && r.data.error) || 'Serveur injoignable, réessayez.');
      if (!r.data || !r.data.ok) return setErr('Identifiant ou mot de passe incorrect, ou ce compte ne peut pas accorder de remise.');
      by = r.data.name;
    }
    const label = pct === 100 ? 'offert' : pct + ' %';
    let amount = cut;
    // the amount is taken from the bill as it is when the discount leaves, not as it was on screen
    store.update(d => {
      const o = d.orders[b.id];
      if (!o) return;
      amount = Math.round(subTotal(billOf(b.id, o, refs.zoneOfTable)) * pct / 100);
      o.discount = { label, amount, reason, by };
      return { kind: 'discount', tid: b.src, text: 'Remise ' + label + ' · ' + b.src + ' · −' + money(amount) + ' · ' + reason + ' · accordée par ' + by };
    }, { ...(self ? {} : { auth: { user: u, password: pass } }), onDone: () => toast('Remise accordée par ' + by + ' · −' + money(amount)) });
    onDone(); onClose();
  };

  return (
    <Sheet title={self ? 'Remise' : 'Remise · validation du manager'} sub={billLabel(b.src) + ' · ' + money(sub)} onClose={onClose}
      foot={<Btn variant="primary" size="lg" block onClick={apply} disabled={busy}>{busy ? 'Vérification…' : 'Valider la remise'}</Btn>}>
      {!self && (
        <div className="grid-2">
          <Field label="Identifiant du manager"><TextInput value={user} onChange={e => { setUser(e.target.value); setErr(''); }} placeholder="Identifiant" autoComplete="off" autoCapitalize="none" /></Field>
          <Field label="Mot de passe"><PasswordInput value={pass} onChange={v => { setPass(v); setErr(''); }} placeholder="••••••••" autoComplete="off" /></Field>
        </div>
      )}
      <Field label="Remise">
        <div className="chips">{PCTS.map(p => <Chip key={p} on={pct === p} onClick={() => { setPct(p); setErr(''); }}>{p === 100 ? 'Offert (100 %)' : p + ' %'}</Chip>)}</div>
      </Field>
      <Field label="Motif">
        <div className="chips">{REASONS.map(r => <Chip key={r} on={reason === r} onClick={() => { setReason(r); setErr(''); }}>{r}</Chip>)}</div>
      </Field>
      <div className={cx('cash-preview', !!pct && 'on')}>{pct ? 'Remise : −' + money(cut) + ' · nouveau total ' + money(sub - cut) : 'Choisissez un montant'}</div>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

export function CancelSheet({ b, onClose }: { b: Bill; onClose: () => void }) {
  const store = getStore(), me = store.me!, mgr = me.access.includes('admin');
  const [user, setUser] = useState(''), [pass, setPass] = useState(''), [reason, setReason] = useState(''), [err, setErr] = useState('');
  const go = () => {
    const why = reason.trim(), u = user.trim().toLowerCase();
    if (!mgr && (!u || !pass)) return setErr('Identifiant et mot de passe du manager requis.');
    if (!why) return setErr('Indiquez le motif de l’annulation.');
    store.update(d => {
      const t = (d.paid || []).find(x => x.id === b.id);
      if (!t || t.status === 'cancelled') return;
      t.status = 'cancelled'; t.cancelReason = why;
      // the bill goes back to pay, under the table's name and the cancelled ticket's number
      const rid = b.src + '-R' + b.ticket, now = Date.now(), ls = t.lines || [], fee = ls.find(l => l.id === 'fee');
      if (!d.orders[rid]) d.orders[rid] = {
        w: null, g: b.g || 1, at: now, ready: false, bill: { mode: 'print', at: now, reopened: b.ticket }, discount: t.discount || null, fee: fee ? fee.unit : 0,
        // the lines keep their first uid, so what the first payment took from stock is not taken again
        lines: ls.filter(l => l.id !== 'fee').map((l, i) => ({ uid: l.uid || rid + '-' + i, id: l.id || '', name: l.name, qty: l.qty, status: 'served' as const, detail: l.detail || '', ...(l.variant !== undefined ? { variant: l.variant } : {}), unit: l.unit, note: '', dest: l.dest || 'cuisine', round: 'r' + now, sentAt: now })),
      };
      return { kind: 'cancel', tid: b.src, text: 'Ticket n° ' + b.ticket + ' annulé · ' + billLabel(b.src) + ' · ' + money(totalOf(b)) + ' · ' + why + ' · addition remise à encaisser' };
    }, { ...(mgr ? {} : { auth: { user: u, password: pass } }), onDone: () => toast('Ticket n° ' + b.ticket + ' annulé') });
    onClose();
  };
  return (
    <Sheet title="Annuler un ticket · manager" sub={'Ticket n° ' + b.ticket + ' · ' + billLabel(b.src) + ' · ' + money(totalOf(b))} onClose={onClose}
      foot={<Btn variant="danger" size="lg" block onClick={go}>Confirmer l’annulation</Btn>}>
      {!mgr && (
        <div className="grid-2">
          <TextInput value={user} onChange={e => { setUser(e.target.value); setErr(''); }} placeholder="Identifiant du manager" autoComplete="off" autoCapitalize="none" />
          <PasswordInput value={pass} onChange={v => { setPass(v); setErr(''); }} placeholder="Mot de passe du manager" autoComplete="off" />
        </div>
      )}
      <TextInput value={reason} onChange={e => { setReason(e.target.value); setErr(''); }} placeholder="Motif de l’annulation" />
      <p className="muted small">Le ticket reste dans l’historique, marqué annulé, et sort du montant attendu dans le tiroir. L’addition revient à encaisser sous le nom {b.src}-R{b.ticket}. Rendez l’argent au client si besoin.</p>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

export function OpenSheet({ onClose, onOpened }: { onClose: () => void; onOpened: () => void }) {
  const store = getStore();
  const [float, setFloat] = useState(''), [err, setErr] = useState('');
  const go = () => {
    const n = parseInt(float.replace(/\D/g, ''), 10);
    if (!Number.isFinite(n)) return setErr('Indiquez le fond de caisse (0 s’il est vide).');
    if (store.state.shift && !store.state.shift.closed) return onOpened();
    store.update(d => {
      if (d.shift && !d.shift.closed) return;
      d.shift = { closed: false, float: n };
      return { kind: 'shift', text: 'Caisse ouverte · fond de caisse ' + money(n) };
    }, { onDone: () => { void store.refetch(); toast('Caisse ouverte · fond de caisse ' + money(n)); } });
    onOpened();
  };
  return (
    <Sheet title="Ouvrir la caisse" sub="Comptez le fond de caisse mis dans le tiroir." onClose={onClose} width="narrow"
      foot={<Btn variant="primary" size="lg" block onClick={go}>{float !== '' ? 'Ouvrir avec ce fond · ' + money(parseInt(float, 10) || 0) : 'Ouvrir avec ce fond'}</Btn>}>
      <TextInput className="cash-float" value={float} inputMode="numeric" placeholder="Fond de caisse" autoFocus
        onChange={e => { setFloat(e.target.value.replace(/[^\d]/g, '')); setErr(''); }} onKeyDown={e => { if (e.key === 'Enter') go(); }} />
      <div className="chips">{[0, 10000, 20000, 50000].map(n => <Chip key={n} onClick={() => { setFloat(String(n)); setErr(''); }}>{money(n)}</Chip>)}</div>
      {err && <ErrorLine>{err}</ErrorLine>}
    </Sheet>
  );
}

export function CloseSheet({ shift, expected, sums, movesIn, movesOut, pending, onClose, onClosed, onZ }: {
  shift: Shift; expected: number; sums: TillSums; movesIn: number; movesOut: number; pending: Bill[]; onClose: () => void; onClosed: (counted: number, exp: number) => void; onZ: (z: Shift) => void;
}) {
  const store = getStore();
  const [counts, setCounts] = useState<number[]>(() => DENOMS.map(() => 0));
  const counted = DENOMS.reduce((a, [v], i) => a + v * (counts[i] || 0), 0), gap = counted - expected;
  const setC = (i: number, n: number) => setCounts(c => c.map((x, j) => (j === i ? Math.max(0, Math.min(99999, n)) : x)));
  const go = () => {
    const detail = DENOMS.map(([value, kind], i) => ({ value, kind, n: counts[i] || 0 }));
    store.update(d => {
      if (!d.shift || d.shift.closed) return;
      d.shift = { ...d.shift, closed: true, counted, countedDetail: detail };
      return { kind: 'shift', text: 'Caisse clôturée · compté ' + money(counted) + ' · attendu ' + money(expected) };
    }, {
      onDone: data => {
        const z = data && data.assigned && data.assigned.shift;
        setTimeout(() => onZ(z || store.state.shift!), 30);
      },
    });
    onClosed(counted, expected);
  };
  const pendT = pending.reduce((a, x) => a + totalOf(x), 0);
  return (
    <Sheet title="Clôture de caisse" sub={'Ouverte à ' + hm(shift.openedAt || Date.now()) + (shift.openedBy ? ' par ' + shift.openedBy : '') + ' · comptez le tiroir billet par billet'}
      onClose={onClose} width="xwide">
      <div className="cash-count">
        <div className="cash-denoms">
          {DENOMS.map(([v, kind], i) => (
            <div key={i} className="cash-denom">
              <b className="tnum">{fmt(v)} F</b>
              <span className="faint">{kind}</span>
              <div className="stepper sm">
                <button type="button" aria-label="remove" onClick={() => setC(i, (counts[i] || 0) - 1)}><Icon name="remove" /></button>
                <input className="tnum" value={String(counts[i] || 0)} inputMode="numeric" aria-label={'Nombre de ' + (kind === 'Billet' ? 'billets' : 'pièces') + ' de ' + v}
                  onFocus={e => e.target.select()} onChange={e => setC(i, parseInt(e.target.value.replace(/\D/g, '') || '0', 10) || 0)} />
                <button type="button" aria-label="add" onClick={() => setC(i, (counts[i] || 0) + 1)}><Icon name="add" /></button>
              </div>
              <span className="tnum sub">{money(v * (counts[i] || 0))}</span>
            </div>
          ))}
        </div>
        <div className="cash-count-sum">
          <div className="kv"><span>Fond de caisse</span><span className="tnum">{money(shift.float)}</span></div>
          <div className="kv"><span>Encaissements espèces</span><span className="tnum">{money(sums.cash)}</span></div>
          {sums.tabCash > 0 && <div className="kv"><span>Ardoises réglées en espèces</span><span className="tnum">{money(sums.tabCash)}</span></div>}
          {movesIn > 0 && <div className="kv"><span>Apports</span><span className="tnum">+{money(movesIn)}</span></div>}
          {movesOut > 0 && <div className="kv"><span>Retraits</span><span className="tnum">−{money(movesOut)}</span></div>}
          <div className="kv b"><span>Attendu</span><span className="tnum">{money(expected)}</span></div>
          <div className="kv b"><span>Compté</span><span className="tnum">{money(counted)}</span></div>
          <div className={cx('cash-gap', gap === 0 ? 'ok' : 'bad')}>
            <div className="kv"><span>Écart</span><b className="tnum">{(gap > 0 ? '+' : gap < 0 ? '−' : '') + money(Math.abs(gap))}</b></div>
            <span>{gap === 0 ? 'La caisse est juste.' : 'L’écart sera signalé au manager avec le rapport.'}</span>
          </div>
          {(sums.momo + sums.card + sums.tab + sums.tabMomo + sums.tabCard) > 0 && (
            <div className="cash-out-drawer">
              <span className="faint">Hors tiroir</span>
              {sums.momo > 0 && <div className="kv"><span>Ventes mobile money</span><span className="tnum">{money(sums.momo)}</span></div>}
              {sums.card > 0 && <div className="kv"><span>Ventes carte</span><span className="tnum">{money(sums.card)}</span></div>}
              {sums.tab > 0 && <div className="kv"><span>Ventes sur ardoise</span><span className="tnum">{money(sums.tab)}</span></div>}
              {sums.tabMomo > 0 && <div className="kv"><span>Ardoises réglées (mobile money)</span><span className="tnum">{money(sums.tabMomo)}</span></div>}
              {sums.tabCard > 0 && <div className="kv"><span>Ardoises réglées (carte)</span><span className="tnum">{money(sums.tabCard)}</span></div>}
            </div>
          )}
          {pending.length > 0 && (
            <div className="cash-warn"><Icon name="person_alert" />{plural(pending.length, 'addition est', 'additions sont')} encore chez les serveurs ({money(pendT)}). Elles restent à leur nom.</div>
          )}
          <div className="grow" />
          <Btn variant="primary" size="lg" block icon="print" onClick={go}>Clôturer et imprimer le rapport</Btn>
        </div>
      </div>
    </Sheet>
  );
}

export function ClosedSheet({ counted, exp, closedAt, onClose, onReopen }: { counted: number; exp: number; closedAt?: number; onClose: () => void; onReopen: () => void }) {
  const gap = counted - exp;
  return (
    <Sheet title="Caisse clôturée" sub={'Clôturée à ' + hm(closedAt || Date.now()) + ' · rapport imprimé'} onClose={onClose} width="narrow"
      foot={<><Btn variant="outline" size="lg" onClick={onClose}>Fermer</Btn><Btn variant="primary" size="lg" className="grow" onClick={onReopen}>Ouvrir une nouvelle caisse</Btn></>}>
      <div className="cash-z">
        <div className="kv"><span>Attendu</span><b className="tnum">{money(exp)}</b></div>
        <div className="kv"><span>Compté</span><b className="tnum">{money(counted)}</b></div>
        <div className={cx('kv', gap === 0 ? 'ok-ink' : 'bad-ink')}><span>Écart</span><b className="tnum">{(gap > 0 ? '+' : gap < 0 ? '−' : '') + money(Math.abs(gap))}</b></div>
      </div>
    </Sheet>
  );
}
