// Taking an order: categories, items, the ticket being built and what was already sent.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { ago, fmt, hm, money, normalize, plural } from '../../lib/format';
import { hasVariant, tableTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import type { Item, Line } from '../../lib/types';
import { Btn, Icon, cx } from '../../ui/ui';
import { addLine, bumpLine, makeLine, markServed, sendDrafts, sendToTill } from './actions';
import { alertForMe, type TabletScreen } from './Tablet';
import { BillSheet, CancelSheet, GuestsSheet, LineSheet, OptionsSheet } from './Sheets';
import { SplitSheet } from './Split';

/** `phone`: a phone order taken on the kitchen or bar screen. It goes to the till when sent, with no waiter. */
type Props = { me: string; tid: string; go: (s: TabletScreen) => void; phone?: boolean };
type Sheet = { k: 'options'; id: string } | { k: 'line'; uid: string } | { k: 'guests' } | { k: 'cancel'; uid: string } | { k: 'bill' } | { k: 'split' } | null;

const STATUS: Record<string, [string, string]> = {
  sent: ['Envoyé', 'dashed'], prep: ['En préparation', ''], ready: ['Prêt', 'ok'], served: ['Servi', 'plain'],
  cancelReq: ['Annulation demandée', 'bad'], cancelled: ['Annulé', 'bad-plain'], unavail: ['Indisponible', 'bad'],
};

export function OrderScreen({ me, tid, go, phone }: Props) {
  const st = useAppState(), refs = useRefs(), now = useNow(15000), store = getStore();
  const o = st.orders[tid];
  const [cat, setCat] = useState<string>(() => sessionStorage.getItem('av-cat') || '');
  const [q, setQ] = useState('');
  const [sheet, setSheet] = useState<Sheet>(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const pickCat = (id: string) => { setCat(id); setQ(''); try { sessionStorage.setItem('av-cat', id); } catch { /* ignore */ } };
  const cur = refs.cats.find(c => c.id === cat) || refs.cats[0];
  const title = orderTitle(tid, o);
  const inboxN = phone ? 0 : (st.inbox || []).filter(x => x.status === 'new' && alertForMe(x, me, st.orders)).length;

  const drafts = o.lines.filter(l => l.status === 'draft');
  const sent = o.lines.filter(l => l.status !== 'draft');
  const qtyBy: Record<string, number> = {}, catN: Record<string, number> = {};
  for (const l of drafts) { qtyBy[l.id] = (qtyBy[l.id] || 0) + l.qty; const c = refs.byId[l.id]?.cat; if (c) catN[c] = (catN[c] || 0) + l.qty; }
  const nq = normalize(q.trim());
  const list = useMemo(() => nq ? refs.items.filter(i => normalize(i.name).includes(nq)) : cur ? refs.items.filter(i => i.cat === cur.id) : [], [nq, refs.items, cur]);
  const photos = refs.items.some(i => i.photo);
  const dC = drafts.filter(l => l.dest === 'cuisine'), dB = drafts.filter(l => l.dest === 'bar');
  const nC = dC.reduce((a, l) => a + l.qty, 0), nB = dB.reduce((a, l) => a + l.qty, 0);
  const sendSub = [nC ? nC + ' en cuisine' : '', nB ? nB + ' au bar' : ''].filter(Boolean).join(' · ');

  const tapItem = (it: Item) => {
    const out = st.menu?.[it.id];
    if (out && out.out) return toast(it.name + ' épuisé · signalé ' + (out.station === 'bar' ? 'par le bar' : 'par la cuisine') + ' à ' + hm(out.at));
    if (it.groups.length) return setSheet({ k: 'options', id: it.id });
    store.update(addLine(tid, makeLine(it, refs.destOf(it.cat), 1, '', it.price, '')));
  };
  const send = () => {
    if (!drafts.length) return;
    store.update((phone ? sendToTill : sendDrafts)(tid, drafts.map(l => l.uid), title));
    toast(title + ' envoyée · ' + [nC ? nC + ' en cuisine' : '', nB ? nB + ' au bar' : ''].filter(Boolean).join(', ') + (phone ? ' · à encaisser à la caisse' : ''));
    go({ k: 'plan' });
  };
  const meta = o.kind
    ? [o.cust?.name, o.kind === 'take' ? 'retrait ' + (o.cust?.when || '') : o.cust?.addr, o.cust?.tel].filter(Boolean).join(' · ')
    : refs.zoneOfTable(tid) + ' · ouverte à ' + hm(o.at) + ' · ' + ago(o.at, now);
  const cats = (dest: 'cuisine' | 'bar') => refs.cats.filter(c => c.dest === dest);
  const total = tableTotal(o);

  const ticket = (
    <>
      <div className="tk-scroll scroll">
        {o.bill && (
          <div className="tk-bill"><Icon name="receipt_long" size={19} />
            {o.bill.outdated ? 'Addition du ' + hm(o.bill.at) + ' dépassée · la commande a changé depuis. Redemandez l’addition pour la mettre à jour.' : 'Addition demandée à ' + hm(o.bill.at) + (o.bill.mode === 'print' ? ' · imprimée à la caisse' : o.bill.mode === 'counter' ? ' · à encaisser au comptoir' : ' · présentée sur la tablette')}
          </div>
        )}
        {sent.length > 0 && (
          <>
            <div className="tk-head"><span className="tk-label faint">Déjà envoyé</span>
              {sent.some(l => l.status === 'ready') && <Btn variant="outline" size="sm" icon="done_all" className="served-btn" onClick={() => store.update(markServed(tid))}>Marquer servi</Btn>}
            </div>
            {sent.map(l => <SentLine key={l.uid} l={l} onClick={() => setSheet({ k: 'cancel', uid: l.uid })} />)}
          </>
        )}
        <div className="tk-head"><span className="tk-label">À envoyer</span><span className="faint tnum">{drafts.length ? plural(nC + nB, 'article', 'articles') : ''}</span></div>
        {!drafts.length && <p className="tk-empty">Touchez un article pour l’ajouter.</p>}
        {dC.length > 0 && <DraftGroup dest="cuisine" lines={dC} tid={tid} onEdit={uid => setSheet({ k: 'line', uid })} />}
        {dB.length > 0 && <DraftGroup dest="bar" lines={dB} tid={tid} onEdit={uid => setSheet({ k: 'line', uid })} />}
      </div>
      <div className="tk-foot">
        <div className="kv"><span className="muted">{o.kind ? (o.fee ? 'Total · livraison ' + money(o.fee) + ' incluse' : 'Total') : 'Total table'}</span><span className="tk-total tnum">{money(total)}</span></div>
        <button type="button" className={cx('send-btn', drafts.length > 0 && 'on')} onClick={send} disabled={!drafts.length}>
          <span className="send-l"><Icon name="send" size={23} />{drafts.length ? 'Envoyer' : 'Rien à envoyer'}</span><span className="send-sub">{sendSub}</span>
        </button>
      </div>
    </>
  );

  return (
    <div className="tab-screen">
      <header className="tab-bar">
        {phone
          ? <Btn variant="soft" icon={sent.length ? 'arrow_back' : 'close'} onClick={() => go({ k: 'plan' })}>{sent.length ? 'Retour' : 'Abandonner'}</Btn>
          : <Btn variant="soft" icon="arrow_back" onClick={() => go({ k: 'plan' })}>Plan{inboxN > 0 && <span className="badge">{inboxN}</span>}</Btn>}
        <div className="ord-title"><h1>{title}</h1><span className="muted ellipsis">{meta}</span></div>
        {!o.kind && <button type="button" className="guests-btn" onClick={() => setSheet({ k: 'guests' })}><Icon name="group" size={20} />{plural(o.g, 'couvert', 'couverts')}</button>}
        <div className="grow" />
        {!phone && <>
          <Btn variant="outline" icon="call_split" className="split-btn" onClick={() => setSheet({ k: 'split' })}>Séparer</Btn>
          <Btn variant="outline" icon="receipt_long" className="bill-btn" onClick={() => setSheet({ k: 'bill' })}>Addition</Btn>
        </>}
      </header>

      <div className="ord">
        <nav className="ord-cats">
          <div className="search">
            <Icon name="search" size={21} />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Rechercher" aria-label="Rechercher un article" />
            {q && <button type="button" className="icon-btn plain" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button>}
          </div>
          {(['cuisine', 'bar'] as const).map(dest => cats(dest).length > 0 && (
            <div key={dest} className="cat-group">
              <span className={cx('cat-dest', dest)}><span className={cx('dot', dest === 'cuisine' ? 'cui' : 'bar')} />{dest === 'cuisine' ? 'Cuisine' : 'Bar'}</span>
              {cats(dest).map(c => (
                <button key={c.id} type="button" className={cx('cat', !nq && cur && c.id === cur.id && 'on', dest)} onClick={() => pickCat(c.id)}>
                  <span className="ellipsis">{c.name}</span>{catN[c.id] ? <span className="tnum">{catN[c.id]}</span> : null}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <section className="ord-grid">
          <div className="grid-head">
            <h2>{nq ? 'Résultats' : cur?.name || 'Carte'}</h2>
            {!nq && cur && <span className={cx('pill', cur.dest === 'cuisine' ? 'cui' : 'bar')}><Icon name={cur.dest === 'cuisine' ? 'skillet' : 'local_bar'} size={17} />{cur.dest === 'cuisine' ? 'Part en cuisine' : 'Part au bar'}</span>}
          </div>
          <div className="items scroll">
            <div className={cx('item-grid', photos && 'photos')}>
              {list.map(it => {
                const out = st.menu?.[it.id]?.out, dest = refs.destOf(it.cat);
                return (
                  <button key={it.id} type="button" className={cx('item', out && 'out', dest)} onClick={() => tapItem(it)}>
                    {photos && (it.photo ? <span className="item-ph" style={{ backgroundImage: `url("${it.photo}")` }} /> : <span className={cx('item-ph', 'none', dest)}><Icon name={dest === 'bar' ? 'local_bar' : 'restaurant'} size={26} /></span>)}
                    <span className="item-body">
                      <span className="item-name">{it.name}</span>
                      <span className="item-foot"><span className="tnum">{(hasVariant(it) ? 'dès ' : '') + money(it.price)}</span>{it.groups.length > 0 && <span className="item-opt"><Icon name="tune" size={16} />Options</span>}</span>
                    </span>
                    {out && <span className="item-out"><Icon name="block" size={16} />Épuisé</span>}
                    {qtyBy[it.id] ? <span className="item-qty tnum">{qtyBy[it.id]}</span> : null}
                  </button>
                );
              })}
            </div>
            {!list.length && <p className="faint" style={{ margin: '24px 0' }}>{refs.items.length ? 'Aucun article ne correspond.' : 'La carte est vide : le manager l’ajoute dans le back-office (Carte & prix).'}</p>}
          </div>
        </section>

        <aside className={cx('ord-ticket', ticketOpen && 'open')}>
          <div className="tk-drawer-head"><b>{title}</b><button type="button" className="icon-btn" onClick={() => setTicketOpen(false)} aria-label="Fermer"><Icon name="close" /></button></div>
          {ticket}
        </aside>
        {ticketOpen && <div className="tk-scrim" onClick={() => setTicketOpen(false)} />}
        <div className="ord-dock">
          <button type="button" className="dock-ticket" onClick={() => setTicketOpen(true)}>
            <Icon name="receipt" />
            <span className="grow"><b>{drafts.length ? plural(nC + nB, 'article à envoyer', 'articles à envoyer') : 'Commande'}</b><small className="tnum">{money(total)}</small></span>
            <Icon name="expand_less" />
          </button>
          <button type="button" className={cx('send-btn', 'compact', drafts.length > 0 && 'on')} onClick={send} disabled={!drafts.length}><Icon name="send" size={22} />Envoyer</button>
        </div>
      </div>

      {sheet?.k === 'options' && refs.byId[sheet.id] && <OptionsSheet item={refs.byId[sheet.id]} onClose={() => setSheet(null)} onAdd={(qty, detail, unit, note, variant) => {
        const it = refs.byId[sheet.id];
        store.update(addLine(tid, makeLine(it, refs.destOf(it.cat), qty, detail, unit, note, variant)));
        setSheet(null);
      }} />}
      {sheet?.k === 'line' && <LineSheet tid={tid} uid={sheet.uid} onClose={() => setSheet(null)} />}
      {sheet?.k === 'guests' && <GuestsSheet tid={tid} mode="edit" me={me} onClose={() => setSheet(null)} onPicked={() => setSheet(null)} />}
      {sheet?.k === 'cancel' && <CancelSheet tid={tid} uid={sheet.uid} onClose={() => setSheet(null)} />}
      {sheet?.k === 'split' && <SplitSheet tid={tid} me={me} go={go} onClose={() => setSheet(null)} />}
      {sheet?.k === 'bill' && <BillSheet tid={tid} onClose={() => setSheet(null)} onPrinted={() => { setSheet(null); go({ k: 'plan' }); }} onShow={() => { setSheet(null); go({ k: 'bill', tid }); }} />}
    </div>
  );
}

function SentLine({ l, onClick }: { l: Line; onClick: () => void }) {
  const [label, cls] = STATUS[l.status === 'cancelled' && l.unavail ? 'unavail' : l.status] || STATUS.sent;
  const sub = [l.detail, l.note && '« ' + l.note + ' »'].filter(Boolean).join(' · ');
  const dim = l.status === 'served' || l.status === 'cancelled';
  return (
    <button type="button" className="sent-line" onClick={onClick}>
      <span className={cx('dot', l.dest === 'cuisine' ? 'cui' : 'bar')} />
      <span className="grow"><span className={cx('sl-name', dim && 'dim', l.status === 'cancelled' && 'strike')}>{l.qty} × {l.name}</span>{sub && <small>{sub}</small>}</span>
      <span className={cx('pill', 'sl-pill', cls)}>{label}</span>
    </button>
  );
}

function DraftGroup({ dest, lines, tid, onEdit }: { dest: 'cuisine' | 'bar'; lines: Line[]; tid: string; onEdit: (uid: string) => void }) {
  const store = getStore();
  return (
    <div className="draft-group">
      <span className={cx('cat-dest', dest)}><span className={cx('dot', dest === 'cuisine' ? 'cui' : 'bar')} />{dest === 'cuisine' ? 'Cuisine' : 'Bar'}</span>
      {lines.map(l => (
        <div key={l.uid} className="draft">
          <div className="qty-box">
            <button type="button" onClick={() => store.update(bumpLine(tid, l.uid, -1, l))} aria-label="Un de moins"><Icon name="remove" size={20} /></button>
            <span className="tnum">{l.qty}</span>
            <button type="button" onClick={() => store.update(bumpLine(tid, l.uid, 1, l))} aria-label="Un de plus"><Icon name="add" size={20} /></button>
          </div>
          <button type="button" className="draft-txt" onClick={() => onEdit(l.uid)}>
            <b>{l.name}</b>
            {l.detail && <small className="muted">{l.detail}</small>}
            {l.note ? <small className={cx('note', dest)}>« {l.note} »</small> : <small className="faint add-note"><Icon name="edit_note" size={15} />Note</small>}
          </button>
          <span className="tnum draft-total">{fmt(l.qty * l.unit)}</span>
        </div>
      ))}
    </div>
  );
}
