// Live orders: every open table, with line changes, cancellations to approve, items to add,
// another waiter or another table, or the whole order cancelled. Used by the back office and by the till
// (its « Commandes » view). Each change reaches the kitchen, the bar, the tablet and the cashier.
import { useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { ago, covers, fmt, hm, money } from '../../lib/format';
import { choiceOut, itemOut } from '../../lib/soldout';
import { billTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import type { Line, Order } from '../../lib/types';
import { actorOf, liveLines } from '../../lib/orderOps';
import { Btn, Chip, Empty, Icon, Seg, Sheet, Stepper, cx } from '../../ui/ui';
import { addItem, cancelOrder, decide, lineOp, moveTable, setGuests, setWaiter } from './actions';
import { ItemPicker } from './ItemPicker';
import './manager.css';

type Filter = 'all' | 'req' | 'bill';
const hasReq = (o: Order) => o.lines.some(l => l.status === 'cancelReq');
const FL: Record<Filter, (o: Order) => boolean> = { all: () => true, req: hasReq, bill: o => !!o.bill };

function statusOf(o: Order): [string, string] {
  if (hasReq(o)) return ['Annulation à valider', 'warn'];
  if (o.bill) return ['Addition demandée', 'bill'];
  if (o.lines.some(l => l.status === 'ready')) return ['Prêt à servir', 'ok'];
  if (o.lines.some(l => l.status === 'sent' || l.status === 'prep')) return ['En préparation', 'gray'];
  if (!o.lines.some(l => l.status !== 'draft')) return ['Ouverte', 'dashed'];
  return ['Servi', 'gray'];
}
const PS: Record<string, [string, string]> = {
  draft: ['Brouillon du serveur', 'dashed'], sent: ['Envoyé', 'gray'], prep: ['En préparation', 'gray'], ready: ['Prêt', 'ok'], served: ['Servi', 'gray'],
  cancelReq: ['Annulation demandée', 'warn'], cancelled: ['Annulé', 'bad'], unavail: ['Indisponible', 'bad'],
};
const REASONS = ['Erreur de saisie', 'Le client a changé d’avis', 'Article indisponible', 'Geste commercial'];

export function Orders({ sel, onSel }: { sel: string | null; onSel: (tid: string | null) => void }) {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(30000);
  const [filter, setFilter] = useState<Filter>('all');
  const orders = st.orders || {};
  const ids = Object.keys(orders);
  const list = ids.filter(k => FL[filter](orders[k])).sort((x, y) => orders[x].at - orders[y].at);
  const cur = sel && orders[sel] ? sel : null;
  const who = (id: string | null) => refs.person(id)?.short || '—';

  return (
    <div className={cx('ord-live', cur && 'has-sel')}>
      <aside className="ord-list">
        <Seg block value={filter} onChange={setFilter} options={([['all', 'Toutes'], ['req', 'À valider'], ['bill', 'Addition']] as [Filter, string][]).map(([id, l]) => [id, l + ' · ' + ids.filter(k => FL[id](orders[k])).length])} />
        <div className="ord-rows">
          {list.length ? list.map(id => {
            const o = orders[id], [pl, pc] = statusOf(o), n = o.lines.filter(l => l.status !== 'cancelled' && l.status !== 'draft').reduce((a, l) => a + l.qty, 0);
            return (
              <button key={id} type="button" className={cx('ord-row', id === cur && 'on')} onClick={() => onSel(id)}>
                <span className="lab">{id}</span>
                <span className="grow">
                  <span className="ord-row-top">
                    <b className="ellipsis">{o.kind ? (o.kind === 'take' ? 'À emporter' : 'Livraison') + (o.cust ? ' · ' + o.cust.name : '') : [refs.zoneOfTable(id), covers(o.g)].filter(Boolean).join(' · ')}</b>
                    <b className="tnum amt">{money(billTotal(o))}</b>
                  </span>
                  <span className="ord-row-bot">
                    <span className="muted small ellipsis">{(o.w ? who(o.w) : 'Sans serveur') + ' · ' + ago(o.at, now) + ' · ' + n + ' art.'}</span>
                    <span className={cx('pill', pc)}>{pl}</span>
                  </span>
                </span>
              </button>
            );
          }) : <Empty small icon="receipt_long" title={ids.length ? 'Rien dans ce filtre' : 'Aucune commande ouverte'}>{ids.length ? 'Essayez un autre filtre.' : 'Les commandes des serveurs arrivent ici en direct.'}</Empty>}
        </div>
      </aside>
      {cur ? <OrderDetail key={cur} tid={cur} o={orders[cur]} onBack={() => onSel(null)} onMoved={to => onSel(to)} /> : (
        <section className="ord-none"><Empty icon="receipt_long" title={list.length ? 'Choisissez une commande' : 'Tout est calme'}>{list.length ? 'Son détail, ses articles et ses actions s’affichent ici.' : 'Les commandes ouvertes apparaissent ici en direct.'}</Empty></section>
      )}
    </div>
  );
}

function OrderDetail({ tid, o, onBack, onMoved }: { tid: string; o: Order; onBack: () => void; onMoved: (to: string) => void }) {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(30000);
  const [panel, setPanel] = useState<'add' | 'waiter' | 'move' | null>(null);
  const [ask, setAsk] = useState<{ uid: string; kind: 'minus' | 'remove' } | null>(null);
  const [reason, setReason] = useState('');
  const [voiding, setVoiding] = useState(false);
  const who = (id: string | null) => refs.person(id)?.short || '—';
  const isT = !o.kind;
  const meta = [o.w ? 'Serveur : ' + who(o.w) : 'Sans serveur', isT ? covers(o.g) : o.cust ? o.cust.name + (o.cust.tel ? ' · ' + o.cust.tel : '') : '', 'ouverte à ' + hm(o.at) + ' · ' + ago(o.at, now)].filter(Boolean).join(' · ');
  const re = new RegExp('(^|[^A-Za-z0-9-])' + tid.replace(/[-]/g, '\\-') + '($|[^0-9])');
  const log = (st.log || []).filter(e => e.tid === tid || re.test(e.text || '')).slice(-10).reverse();
  const toggle = (p: typeof panel) => setPanel(cur => (cur === p ? null : p));

  return (
    <section className="ord-detail">
      <button type="button" className="ord-back" onClick={onBack}><Icon name="arrow_back" />Commandes</button>
      <div className="card ord-card">
        <div className="ord-head">
          <div className="grow">
            <h2>{orderTitle(tid, o)}{isT && refs.zoneOfTable(tid) ? ' · ' + refs.zoneOfTable(tid) : ''}</h2>
            <span className="muted">{meta}</span>
          </div>
          <div className="ord-total">
            <b className="tnum">{money(billTotal(o))}</b>
            <span className={cx('small', o.bill ? 'bill-ink' : 'faint')}>{o.bill ? (o.bill.outdated ? 'Addition modifiée · à réimprimer' : 'Addition demandée à ' + hm(o.bill.at)) : 'Addition pas encore demandée'}</span>
          </div>
        </div>
        <div className="ord-tools">
          <Btn variant={panel === 'add' ? 'primary' : 'outline'} size="sm" icon="add" onClick={() => toggle('add')}>Ajouter un article</Btn>
          <Btn variant={panel === 'waiter' ? 'primary' : 'outline'} size="sm" icon="person" onClick={() => toggle('waiter')}>Changer de serveur</Btn>
          {isT && <Btn variant={panel === 'move' ? 'primary' : 'outline'} size="sm" icon="swap_horiz" onClick={() => toggle('move')}>Changer de table</Btn>}
          {isT && <span className="ord-guests"><span className="muted small">Couverts</span><Stepper value={o.g} onMinus={() => setGuests(tid, -1)} onPlus={() => setGuests(tid, 1)} /></span>}
          <Btn variant="danger-outline" size="sm" icon="block" className={cx(!isT && 'ord-void')} onClick={() => setVoiding(true)}>{liveLines(o).length ? 'Annuler toute la commande' : isT ? 'Libérer la table' : 'Fermer la commande'}</Btn>
        </div>
        {panel === 'waiter' && (
          <div className="ord-panel">
            <span className="section-label">Confier la table à</span>
            <div className="chips">
              {refs.waiters.filter(p => p.status !== 'suspended').map(p => (
                <Chip key={p.id} on={p.id === o.w} onClick={() => { setWaiter(tid, p.id, who); setPanel(null); }}>{p.short + (p.id === o.w ? ' · actuel' : '')}</Chip>
              ))}
            </div>
          </div>
        )}
        {panel === 'move' && isT && (
          <div className="ord-panel">
            <span className="section-label">Déplacer vers une table libre</span>
            {refs.zones.map(z => {
              const free = refs.tables.filter(t => t.zone === z.id && !st.orders[t.id]);
              return free.length ? (
                <div key={z.id} className="ord-zone">
                  <span className="muted small">{z.name}</span>
                  <div className="chips">{free.map(t => <Chip key={t.id} size="sm" onClick={() => { if (moveTable(tid, t.id)) onMoved(t.id); }}>{t.id + ' · ' + t.seats + ' pl.'}</Chip>)}</div>
                </div>
              ) : null;
            })}
            {!refs.tables.some(t => !st.orders[t.id]) && <span className="faint">Aucune table libre.</span>}
          </div>
        )}
        {panel === 'add' && <AddPanel tid={tid} />}
        <div className="ord-lines">
          {o.lines.map(l => (
            <LineRow key={l.uid} l={l} o={o} tid={tid} asking={ask?.uid === l.uid ? ask.kind : null} reason={reason} who={who}
              onAsk={kind => { setAsk({ uid: l.uid, kind }); setReason(''); }} onReason={setReason}
              onCancelAsk={() => { setAsk(null); setReason(''); }}
              onConfirm={() => { if (ask && reason) { lineOp(tid, l.uid, ask.kind, reason); setAsk(null); setReason(''); } }} />
          ))}
          {!o.lines.length && <Empty icon="restaurant">Aucun article pour l’instant.</Empty>}
        </div>
      </div>
      <div className="card ord-log">
        <div className="card-head"><h3>Historique de la table</h3></div>
        {log.length ? log.map((e, i) => (
          <div key={i} className="log-row"><span className="faint tnum">{hm(e.at)}</span><span className="grow">{e.text}</span><span className="faint small">{e.who || ''}</span></div>
        )) : <Empty small icon="history" title="Aucun changement">Les ajouts, annulations et transferts de cette table s’affichent ici.</Empty>}
      </div>
      {voiding && <VoidSheet tid={tid} o={o} onClose={() => setVoiding(false)} />}
    </section>
  );
}

/** the whole order goes away: what is on it, a reason, one button */
function VoidSheet({ tid, o, onClose }: { tid: string; o: Order; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const live = liveLines(o), served = live.filter(l => l.status === 'served'), title = orderTitle(tid, o);
  const go = () => { cancelOrder(tid, live.map(l => l.uid), reason); onClose(); };
  if (!live.length) {
    return (
      <Sheet title={'Fermer · ' + title} width="narrow" onClose={onClose} foot={<Btn variant="primary" size="lg" block onClick={go}>{o.kind ? 'Fermer la commande' : 'Libérer la table'}</Btn>}>
        <p className="muted">Il n’y a plus rien à payer sur cette commande.</p>
      </Sheet>
    );
  }
  return (
    <Sheet title="Annuler toute la commande" sub={title + ' · ' + money(billTotal(o))} onClose={onClose}
      foot={<Btn variant="danger" size="lg" block disabled={!reason} onClick={go}>{reason ? 'Confirmer l’annulation' : 'Choisissez le motif'}</Btn>}>
      <div className="void-lines">
        {live.map(l => <div key={l.uid} className="kv"><span>{l.qty} × {l.name}{l.status === 'draft' ? ' · pas encore envoyé' : l.status === 'served' ? ' · déjà servi' : ''}</span><span className="tnum muted">{fmt(l.qty * l.unit)} F</span></div>)}
      </div>
      {served.length > 0 && <div className="void-warn"><Icon name="error" size={19} />{served.length > 1 ? 'Des articles sont déjà servis' : 'Un article est déjà servi'} : compté en perte.</div>}
      <span className="section-label">Motif</span>
      <div className="chips">{REASONS.map(r => <Chip key={r} on={reason === r} onClick={() => setReason(r)}>{r}</Chip>)}</div>
      <p className="muted small">La table devient libre. La cuisine, le bar et le serveur sont prévenus. L’annulation reste dans le journal, avec votre nom.</p>
    </Sheet>
  );
}

function LineRow({ l, o, tid, asking, reason, who, onAsk, onReason, onCancelAsk, onConfirm }: {
  l: Line; o: Order; tid: string; asking: 'minus' | 'remove' | null; reason: string; who: (id: string | null) => string;
  onAsk: (k: 'minus' | 'remove') => void; onReason: (r: string) => void; onCancelAsk: () => void; onConfirm: () => void;
}) {
  const [pl, pc] = PS[l.status === 'cancelled' && l.unavail ? 'unavail' : l.status] || PS.sent;
  const can = ['sent', 'prep', 'ready', 'served'].includes(l.status), gone = l.status === 'cancelled';
  const sub = [l.take ? 'À emporter' : '', l.detail, l.note && '« ' + l.note + ' »', gone && l.reason ? l.reason + (l.by ? ' · ' + l.by : '') : '', l.mgrAdd && !gone ? 'Ajouté par ' + actorOf(l.till) : ''].filter(Boolean).join(' · ');
  return (
    <div className={cx('ord-line', gone && 'gone', l.status === 'draft' && 'draft', asking && 'asking')}>
      <div className="ord-line-main">
        <i className={cx('dot', l.dest === 'bar' ? 'bar' : 'cui')} />
        {can ? (
          <span className="ord-qty">
            <button type="button" className="icon-btn" aria-label={'Retirer un ' + l.name} onClick={() => onAsk(l.qty > 1 ? 'minus' : 'remove')}><Icon name="remove" /></button>
            <b className="tnum">{l.qty}</b>
            <button type="button" className="icon-btn" aria-label={'Ajouter un ' + l.name} onClick={() => lineOp(tid, l.uid, 'plus')}><Icon name="add" /></button>
          </span>
        ) : <span className="ord-qty static tnum">{l.qty} ×</span>}
        <span className="grow ord-line-text"><b>{l.name}</b>{sub && <span className="muted small">{sub}</span>}</span>
        <span className={cx('pill', pc)}>{pl}</span>
        <span className="tnum ord-line-total">{gone ? '—' : fmt(l.qty * l.unit) + ' F'}</span>
        {can && <button type="button" className="icon-btn plain" aria-label={'Retirer ' + l.name} title="Retirer de la commande" onClick={() => onAsk('remove')}><Icon name="delete" /></button>}
      </div>
      {l.status === 'cancelReq' && (
        <div className="ord-req">
          <span className="grow small">Demandée par {who(o.w)}{l.reqAt ? ' à ' + hm(l.reqAt) : ''} · {l.reason || ''}</span>
          <Btn variant="outline" size="sm" onClick={() => decide(tid, l.uid, false, who)}>Refuser</Btn>
          <Btn variant="danger" size="sm" onClick={() => decide(tid, l.uid, true, who)}>Accepter l’annulation</Btn>
        </div>
      )}
      {asking && (
        <div className="ord-ask">
          <span className="small"><b>{asking === 'minus' ? 'Retirer 1 × ' + l.name : 'Retirer ' + l.qty + ' × ' + l.name}</b>{l.status === 'served' ? ' · déjà servi, compté en perte' : ''} · choisissez le motif</span>
          <div className="chips">{REASONS.map(r => <Chip key={r} size="sm" on={reason === r} onClick={() => onReason(r)}>{r}</Chip>)}</div>
          <div className="ord-ask-btns">
            <Btn variant="ghost" size="sm" onClick={onCancelAsk}>Annuler</Btn>
            <Btn variant="danger" size="sm" disabled={!reason} onClick={onConfirm}>Retirer</Btn>
          </div>
        </div>
      )}
    </div>
  );
}

function AddPanel({ tid }: { tid: string }) {
  const st = useAppState();
  const refs = useRefs();
  return <ItemPicker out={id => !!itemOut(st.menu, id)} outChoice={name => !!choiceOut(st.menu, name)} onPick={(it, _sel, r) => addItem(tid, it, refs.destOf(it.cat), r.detail, r.unit, r.variant)} />;
}
