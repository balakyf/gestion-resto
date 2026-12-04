// Floor plan: zones, tables by status, this waiter's tables and what they owe the cashier.
import { useMemo, useState } from 'react';
import { getStore } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { useSize } from '../../lib/useSize';
import { ago, hm, money, plural } from '../../lib/format';
import { tableTotal } from '../../lib/money';
import type { PlacedTable } from '../../lib/refs';
import type { Alert, Order } from '../../lib/types';
import { Avatar, Btn, Empty, Icon, cx } from '../../ui/ui';
import { alertForMe, lock, type TabletScreen } from './Tablet';
import { GuestsSheet, InfoSheet, NewTakeawaySheet, QrSheet, UnavailSheet } from './Sheets';
import { inboxDone } from './actions';
import { toast } from '../../lib/toast';

type Props = { me: string; since: number; go: (s: TabletScreen) => void };
type Sheet = { k: 'guests'; tid: string } | { k: 'info'; tid: string } | { k: 'take' } | { k: 'unav'; id: string } | { k: 'qr'; id: string } | null;

export function Plan({ me, since, go }: Props) {
  const st = useAppState(), refs = useRefs(), now = useNow(15000);
  const [zone, setZone] = useState<string>(() => sessionStorage.getItem('av-zone') || '');
  const [sheet, setSheet] = useState<Sheet>(null);
  const zoneId = refs.zones.some(z => z.id === zone) ? zone : refs.zones[0]?.id || '';
  const pickZone = (id: string) => { setZone(id); try { sessionStorage.setItem('av-zone', id); } catch { /* ignore */ } };
  const p = refs.person(me) || getStore().me!;

  const mine = useMemo(() => Object.keys(st.orders).filter(id => st.orders[id].w === me).map(id => {
    const o = st.orders[id], pending = o.lines.some(l => l.status === 'sent' || l.status === 'prep');
    const pill: [string, string] = o.ready ? ['Prêt à servir', 'ok'] : o.bill ? ['Addition', 'bill'] : pending ? ['En préparation', ''] : o.lines.some(l => l.status !== 'draft') ? ['Servi', 'gray'] : ['Ouverte', 'dashed'];
    return { id, o, pill, rank: o.ready ? 0 : pending ? 1 : o.bill ? 3 : 2 };
  }).sort((a, b) => a.rank - b.rank || a.o.at - b.o.at), [st.orders, me]);
  const billed = mine.filter(x => x.o.bill);
  const inbox = (st.inbox || []).filter(x => x.status === 'new' && alertForMe(x, me, st.orders)).sort((a, b) => ((a.kind === 'unavail' ? 0 : 1) - (b.kind === 'unavail' ? 0 : 1)) || a.at - b.at);

  const tap = (t: PlacedTable) => {
    const o = st.orders[t.id];
    if (o && o.w === me) return go({ k: 'order', tid: t.id });
    if (o) return setSheet({ k: 'info', tid: t.id });
    setSheet({ k: 'guests', tid: t.id });
  };
  const openMine = (id: string) => { const t = refs.tables.find(x => x.id === id); if (t) pickZone(t.zone); go({ k: 'order', tid: id }); };

  return (
    <div className="tab-screen">
      <header className="tab-bar">
        <div className="tab-brand"><span className="brand-mark">AV</span><span className="tab-brand-name">Au Village</span></div>
        {refs.zones.length > 0 && <nav className="zone-tabs" aria-label="Zones">
          {refs.zones.map(z => {
            const ts = refs.tables.filter(t => t.zone === z.id);
            return (
              <button key={z.id} type="button" className={cx(z.id === zoneId && 'on')} onClick={() => pickZone(z.id)}>
                <span>{z.name}</span><span className="tnum">{ts.filter(t => st.orders[t.id]).length}/{ts.length}</span>
              </button>
            );
          })}
        </nav>}
        <div className="grow" />
        <button type="button" className="tab-me" onClick={() => go({ k: 'profile' })}>
          <Avatar ini={p.ini} />
          <span className="tab-me-text"><b>{p.name}</b><small>Mon profil · Connecté depuis {hm(since)}</small></span>
        </button>
        <Btn variant="outline" icon="lock" onClick={lock}>Verrouiller</Btn>
      </header>

      <div className="plan">
        <div className="plan-main">
          {refs.zones.length === 0
            ? <div className="plan-empty"><Empty icon="table_restaurant" title="Aucune table pour l’instant">Le manager crée les zones et les tables dans le back-office, page Salle. Elles apparaissent ici tout de suite.</Empty></div>
            : <FloorCanvas tables={refs.tables.filter(t => t.zone === zoneId)} orders={st.orders} me={me} now={now} onTap={tap} ini={id => refs.person(id)?.ini || '?'} />}
          <div className="legend">
            <span><i className="sw free" />Libre</span>
            <span><i className="sw mine" />Mes tables</span>
            <span><i className="sw other" />Autre serveur</span>
            <span><i className="sw bill" />Addition demandée</span>
            <span><span className="pill ok sm-pill">Prêt</span>À servir</span>
          </div>
        </div>

        <aside className="plan-side">
          {inbox.length > 0 && (
            <div className="inbox">
              <span className="inbox-title"><Icon name="notifications_active" size={19} />À traiter · {inbox.length}</span>
              {inbox.map(x => <InboxRow key={x.id} x={x} now={now} free={!st.orders[x.table]} onOpen={() => {
                if (x.kind === 'unavail' || x.kind === 'qr') return setSheet({ k: x.kind === 'qr' ? 'qr' : 'unav', id: x.id });
                // a call or a bill request: the waiter is on the way
                getStore().update(inboxDone(x.id, p.short));
                const o = st.orders[x.table];
                if (x.kind === 'bill' && o && o.w === me) { toast('Table ' + x.table + ' · préparez l’addition'); go({ k: 'order', tid: x.table }); }
                else toast('Table ' + x.table + ' · ' + p.short + ' arrive');
              }} />)}
            </div>
          )}
          <div className="side-top">
            <div className="side-actions">
              <button type="button" className="side-action" onClick={() => setSheet({ k: 'take' })}><span className="side-action-ic"><Icon name="takeout_dining" size={22} /></span><span className="grow"><b>À emporter</b><small>Commande sans table</small></span><Icon name="chevron_right" className="faint" /></button>
            </div>
            <div className="cash-due">
              <span className="cash-label"><Icon name="payments" size={19} />À remettre à la caisse</span>
              <span className="cash-amount tnum">{money(billed.reduce((a, x) => a + tableTotal(x.o), 0))}</span>
              <span className="faint">{billed.length ? plural(billed.length, 'addition en attente', 'additions en attente') + ' d’encaissement' : 'Aucune addition en attente'}</span>
            </div>
          </div>
          <div className="mine-head"><b>Mes tables</b><span className="faint tnum">{mine.length}</span></div>
          <div className="mine-list scroll">
            {mine.map(({ id, o, pill }) => (
              <button key={id} type="button" className="mine-row" onClick={() => openMine(id)}>
                <span className="mine-id">{id}</span>
                <span className="grow">
                  <span className="mine-row-top"><b className="tnum">{money(tableTotal(o))}</b><span className={cx('pill', pill[1])}>{pill[0]}</span></span>
                  <small className="ellipsis">{o.kind ? 'À emporter · ' + (o.cust?.name || '') + ' · retrait ' + (o.cust?.when || '') : refs.zoneOfTable(id) + ' · ' + o.g + ' couv. · ' + ago(o.at, now)}</small>
                </span>
              </button>
            ))}
            {!mine.length && <Empty small icon="touch_app" title="Aucune table en cours">Touchez une table libre sur le plan pour commencer.</Empty>}
          </div>
        </aside>
      </div>

      {sheet?.k === 'guests' && <GuestsSheet tid={sheet.tid} mode="new" onClose={() => setSheet(null)} onPicked={() => { const tid = sheet.tid; setSheet(null); go({ k: 'order', tid }); }} me={me} />}
      {sheet?.k === 'info' && <InfoSheet tid={sheet.tid} onClose={() => setSheet(null)} />}
      {sheet?.k === 'take' && <NewTakeawaySheet me={me} onClose={() => setSheet(null)} onCreated={tid => { setSheet(null); go({ k: 'order', tid }); }} />}
      {sheet?.k === 'qr' && <QrSheet id={sheet.id} me={me} onClose={() => setSheet(null)} onSent={tid => { setSheet(null); const t = refs.tables.find(x => x.id === tid); if (t) pickZone(t.zone); }} />}
      {sheet?.k === 'unav' && <UnavailSheet id={sheet.id} me={me} onClose={() => setSheet(null)} onOpen={tid => { setSheet(null); go({ k: 'order', tid }); }} />}
    </div>
  );
}

const KIND: Record<Alert['kind'], [string, string]> = { qr: ['qr_code_2', 'Commande QR'], call: ['front_hand', 'Appel'], bill: ['receipt_long', 'L’addition'], unavail: ['remove_shopping_cart', 'Indisponible'] };
function InboxRow({ x, now, free, onOpen }: { x: Alert; now: number; free: boolean; onOpen: () => void }) {
  const sub = x.kind === 'unavail' ? x.lines.map(l => l.qty + ' × ' + l.name).join(', ') + ' · ' + (x.station === 'bar' ? 'bar' : 'cuisine')
    : x.kind === 'qr' ? plural(x.lines.reduce((a, l) => a + l.qty, 0), 'article', 'articles') + (x.name ? ' · ' + x.name : '') + (free ? ' · table libre' : '')
    : x.kind === 'bill' ? 'Le client demande l’addition' : 'Le client appelle un serveur';
  return (
    <div className={cx('inbox-row', 'k-' + x.kind)}>
      <Icon name={KIND[x.kind][0]} className="inbox-ic" />
      <span className="grow">
        <b>{KIND[x.kind][1]} · Table {x.table}</b>
        <small className="ellipsis">{sub} · {ago(x.at, now)}</small>
      </span>
      <Btn variant="primary" size="sm" onClick={onOpen}>{x.kind === 'qr' || x.kind === 'unavail' ? 'Voir' : 'J’y vais'}</Btn>
    </div>
  );
}

/** The floor drawn at the prototype's coordinates, scaled to fit the space it has. */
function FloorCanvas({ tables, orders, me, now, onTap, ini }: { tables: PlacedTable[]; orders: Record<string, Order>; me: string; now: number; onTap: (t: PlacedTable) => void; ini: (id: string | null) => string }) {
  const [ref, size] = useSize<HTMLDivElement>();
  const PAD = 24;
  const cw = Math.max(400, ...tables.map(t => t.x + t.w)) + PAD, ch = Math.max(300, ...tables.map(t => t.y + t.h)) + PAD;
  // fill the width (the plan scrolls if it is taller than the screen); never smaller than a finger can tap
  const scale = size.w ? Math.max(0.6, Math.min(1.3, (size.w - 2) / cw)) : 1;
  return (
    <div className="floor" ref={ref}>
      <div className="floor-inner" style={{ width: cw * scale, height: ch * scale }}>
        <div style={{ width: cw, height: ch, transform: `scale(${scale})`, transformOrigin: '0 0', position: 'relative' }}>
          {tables.map(t => {
            const o = orders[t.id], round = t.shape === 'round' || t.shape === 'big';
            const k = o ? (o.w === me ? (o.bill ? 'bill' : 'mine') : 'other') : 'free';
            const otherBill = !!(o && o.bill && o.w !== me);
            const sub1 = o ? money(tableTotal(o)) : t.seats + ' places';
            const sub2 = o ? (otherBill ? 'Addition' : (t.shape === 'round' ? ago(o.at, now) : o.g + ' couv. · ' + ago(o.at, now))) : '';
            return (
              <button key={t.id} type="button" className={cx('tbl', k, round && 'round', otherBill && 'other-bill')} style={{ left: t.x, top: t.y, width: t.w, height: t.h }} onClick={() => onTap(t)} aria-label={'Table ' + t.id}>
                <span className="tbl-id">{t.id}</span>
                <span className="tbl-sub tnum">{sub1}</span>
                {sub2 && <span className="tbl-sub2">{sub2}</span>}
                {o && o.w === me && o.ready && <span className="tbl-ready"><Icon name="room_service" size={16} />Prêt</span>}
                {o && o.w !== me && <span className="tbl-ini">{ini(o.w)}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
