// The bill shown to the customer at the table.
import { getStore } from '../../lib/store';
import { useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { covers, dateFr, fmt, hm } from '../../lib/format';
import { billTotal, billedLines } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn } from '../../ui/ui';
import { askBill } from './actions';
import type { TabletScreen } from './Tablet';
import { partsOf } from './Split';

export function BillView({ tid, go, parts }: { me: string; tid: string; parts?: number; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow(30000), store = getStore();
  const o = st.orders[tid];
  const p = refs.person(o.w), title = orderTitle(tid, o);
  const lines = billedLines(o);
  const [sending, setSending] = useState(false);
  // cash is taken only once the server has recorded this very bill: another tablet may have added an item meanwhile
  const done = () => {
    if (sending) return;
    const at = Date.now();
    const changed = () => { setSending(false); toast('La commande a changé : envoyez ou retirez les articles en attente, puis redemandez l’addition', true); };
    const ours = () => getStore().state.orders[tid]?.bill?.at === at;
    store.update(askBill(tid, 'tablet', at), {
      onDone: () => { if (!ours()) return changed(); toast(title + ' · encaissez en espèces, puis remettez à la caisse'); go({ k: 'plan' }); },
      onError: changed,
    });
    if (!ours()) return changed();
    if (!store.online) { toast(title + ' · addition notée hors connexion, envoyée au retour du réseau'); go({ k: 'plan' }); return; }
    setSending(true);
  };
  return (
    <div className="tab-screen bv">
      <header className="tab-bar">
        <Btn variant="soft" icon="arrow_back" className="ic-btn-sm" onClick={() => go({ k: 'order', tid })} aria-label="Commande"><span className="lbl">Commande</span></Btn>
        <span className="pill gray bv-tag">Vue client</span>
        <div className="grow" />
        <Btn variant="primary" size="lg" icon="check" onClick={done} disabled={sending}>{sending ? 'Envoi…' : 'Terminé'}</Btn>
      </header>
      <div className="bv-body scroll">
        <article className="bv-card">
          <div className="bv-brand"><span className="brand-mark">AV</span><b>{st.settings.name || 'Au Village'}</b></div>
          <div className="bv-meta">
            <b>{title}{o.kind ? '' : ' · ' + refs.zoneOfTable(tid)}</b>
            <span className="muted">{[covers(o.g), 'Serveur : ' + (p?.short || '—')].filter(Boolean).join(' · ')}</span>
            <span className="faint tnum">{dateFr(now, { day: '2-digit', month: '2-digit', year: 'numeric' })} · {hm(now)}</span>
          </div>
          <div className="bv-lines">
            {lines.map(l => (
              <div key={l.uid} className="bv-line"><span className="bv-q tnum">{l.qty}</span><span className="grow"><span>{l.name}</span>{l.detail && <small className="faint">{l.detail}</small>}</span><span className="tnum">{fmt(l.qty * l.unit)}</span></div>
            ))}
            {!!o.fee && <div className="bv-line"><span className="bv-q tnum">1</span><span className="grow">Frais de livraison</span><span className="tnum">{fmt(o.fee)}</span></div>}
            {o.discount && <div className="bv-line"><span className="bv-q" /><span className="grow"><span>Remise {o.discount.label}</span>{o.discount.reason && <small className="faint">{o.discount.reason}</small>}</span><span className="tnum">−{fmt(o.discount.amount)}</span></div>}
          </div>
          <div className="bv-total"><span>Total à payer</span><b className="tnum">{fmt(billTotal(o))} FCFA</b></div>
          {parts && parts > 1 && (
            <div className="bv-parts">
              <span className="muted">Partagé en {parts} parts égales</span>
              {partsOf(billTotal(o), parts).map((p, i) => <div key={i} className="kv"><span>Part {i + 1}</span><b className="tnum">{fmt(p)} F</b></div>)}
            </div>
          )}
          <p className="faint bv-foot">Paiement en espèces · Merci de votre visite</p>
        </article>
      </div>
    </div>
  );
}
