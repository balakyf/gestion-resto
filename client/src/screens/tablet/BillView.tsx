// The bill shown to the customer at the table.
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { dateFr, fmt, hm, plural } from '../../lib/format';
import { billTotal, billedLines } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import { Btn } from '../../ui/ui';
import { askBill } from './actions';
import type { TabletScreen } from './Tablet';

export function BillView({ tid, go }: { me: string; tid: string; go: (s: TabletScreen) => void }) {
  const st = useAppState(), refs = useRefs(), now = useNow(30000), store = getStore();
  const o = st.orders[tid];
  const p = refs.person(o.w), title = orderTitle(tid, o);
  const lines = billedLines(o);
  const done = () => {
    const at = Date.now();
    const b = store.update(askBill(tid, 'tablet')).orders[tid]?.bill;
    // another tablet may have added an item meanwhile: then no bill was recorded, and no cash should be taken yet
    if (!b || b.at < at) { toast('La commande a changé : envoyez ou retirez les articles en attente, puis redemandez l’addition', true); return; }
    toast(title + ' · encaissez en espèces, puis remettez à la caisse'); go({ k: 'plan' });
  };
  return (
    <div className="tab-screen bv">
      <header className="tab-bar">
        <Btn variant="soft" icon="arrow_back" onClick={() => go({ k: 'order', tid })}>Commande</Btn>
        <span className="pill gray bv-tag">Vue client</span>
        <div className="grow" />
        <Btn variant="primary" size="lg" icon="check" onClick={done}>Terminé</Btn>
      </header>
      <div className="bv-body scroll">
        <article className="bv-card">
          <div className="bv-brand"><span className="brand-mark">AV</span><b>{st.settings.name || 'Au Village'}</b></div>
          <div className="bv-meta">
            <b>{title}{o.kind ? '' : ' · ' + refs.zoneOfTable(tid)}</b>
            <span className="muted">{plural(o.g, 'couvert', 'couverts')} · Serveur : {p?.short || '—'}</span>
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
          <p className="faint bv-foot">Paiement en espèces · Merci de votre visite</p>
        </article>
      </div>
    </div>
  );
}
