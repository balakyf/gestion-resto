// Dashboard: the current till's real sales, cancellations to approve, alerts, best sellers.
import { useMemo } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { hm, money, plural } from '../../lib/format';
import { isOut, outLabel } from '../../lib/soldout';
import { billTotal } from '../../lib/money';
import { orderTitle } from '../../lib/refs';
import type { Line, Order, Paid, State } from '../../lib/types';
import { Btn, Empty, Icon, cx } from '../../ui/ui';
import { decide } from './actions';
import { StackChart } from './charts';

const hh = (t: number) => String(new Date(t).getHours()).padStart(2, '0') + 'h';

export function approvalsOf(st: State): { tid: string; o: Order; l: Line }[] {
  const out: { tid: string; o: Order; l: Line }[] = [];
  for (const [tid, o] of Object.entries(st.orders || {})) for (const l of o.lines) if (l.status === 'cancelReq') out.push({ tid, o, l });
  return out.sort((x, y) => (x.l.reqAt || 0) - (y.l.reqAt || 0));
}

const destTot = (b: Paid, d: 'cuisine' | 'bar') => (b.lines || []).filter(l => (l.dest === 'bar' ? 'bar' : 'cuisine') === d).reduce((a, l) => a + l.qty * l.unit, 0);
const SL: Record<string, string> = { sent: 'pas encore accepté', prep: 'en préparation', ready: 'prêt, pas encore servi', served: 'déjà servi' };

export function Dashboard({ onOpenOrder }: { onOpenOrder: (tid: string) => void }) {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(30000);
  const shift = st.shift;
  const who = (id: string | null) => refs.person(id)?.short || '—';

  const all = (st.paid || []).filter(b => !shift || b.shiftId == null || b.shiftId === shift.id);
  const paid = all.filter(b => b.status !== 'cancelled'), canc = all.filter(b => b.status === 'cancelled');
  const ca = paid.reduce((a, b) => a + (b.total || 0), 0), cui = paid.reduce((a, b) => a + destTot(b, 'cuisine'), 0), bar = paid.reduce((a, b) => a + destTot(b, 'bar'), 0);
  const covers = paid.reduce((a, b) => a + (Number(b.g) || 0), 0);
  const pend = Object.values(st.orders || {}).filter(o => o.bill);
  const open = Object.keys(st.orders || {}).length;

  const kpis = [
    { icon: 'payments', label: 'Chiffre d’affaires', value: money(ca), sub: 'Cuisine ' + money(cui) + ' · Bar ' + money(bar) },
    { icon: 'group', label: 'Couverts', value: String(covers), sub: plural(paid.length, 'ticket', 'tickets') + (canc.length ? ' · ' + plural(canc.length, 'annulé', 'annulés') : '') },
    { icon: 'receipt', label: 'Ticket moyen', value: money(paid.length ? ca / paid.length : 0), sub: 'par addition encaissée' },
    { icon: 'pending_actions', label: 'Additions en attente', value: money(pend.reduce((a, o) => a + billTotal(o), 0)), sub: plural(pend.length, 'addition', 'additions') + ' · ' + plural(open, 'commande ouverte', 'commandes ouvertes'), bill: true },
  ];

  // sales per hour since the till opened (at most the last 12 hours)
  const hours = useMemo(() => {
    const H = 3600000, start = shift?.openedAt || (paid.length ? Math.min(...paid.map(b => b.paidAt)) : now), end = shift && shift.closed ? shift.closedAt || now : now;
    const h0 = Math.max(Math.floor(start / H), Math.floor(end / H) - 11), out = [];
    for (let h = h0; h <= Math.floor(end / H); h++) {
      const bs = paid.filter(b => Math.floor(b.paidAt / H) === h);
      out.push({ t: h * H, cui: bs.reduce((a, b) => a + destTot(b, 'cuisine'), 0), bar: bs.reduce((a, b) => a + destTot(b, 'bar'), 0) });
    }
    return out;
  }, [paid, shift, now]);

  const ap = approvalsOf(st);

  const alerts: { icon: string; text: string; meta: string; tone: 'red' | 'amber' | 'gray'; tid?: string }[] = [];
  if (!shift) alerts.push({ icon: 'point_of_sale', text: 'Caisse pas encore ouverte', meta: 'La caissière l’ouvre avec le fond de caisse', tone: 'amber' });
  else if (shift.closed) {
    const g = shift.gap || 0;
    alerts.push({ icon: 'lock', text: 'Caisse clôturée à ' + hm(shift.closedAt || 0) + ' par ' + (shift.closedBy || ''), meta: 'Attendu ' + money(shift.expected || 0) + ' · compté ' + money(shift.counted || 0) + ' · écart ' + (g > 0 ? '+' : g < 0 ? '−' : '') + money(Math.abs(g)), tone: g ? 'red' : 'gray' });
  } else alerts.push({ icon: 'point_of_sale', text: 'Caisse ouverte à ' + hm(shift.openedAt || 0) + ' par ' + (shift.openedBy || ''), meta: 'Fond de caisse ' + money(shift.float), tone: 'gray' });
  const seen = new Set<string>();
  for (const [id, x] of Object.entries(st.menu || {})) {
    const name = x?.name || refs.byId[id]?.name || id;
    if (!isOut(x) || seen.has(name)) continue;
    seen.add(name);
    alerts.push(x.until
      ? { icon: 'schedule', text: name + ' pas encore prêt', meta: outLabel(x) + (x.by ? ' · signalé par ' + x.by : '') + ' · revient en vente tout seul', tone: 'amber' }
      : x.stock ? { icon: 'block', text: name + ' épuisé', meta: 'Stock à 0 au magasin et au bar · revient en vente à l’arrivage', tone: 'red' }
      : { icon: 'block', text: name + ' épuisé', meta: (x.at ? hm(x.at) + ' · ' : '') + (x.by ? 'signalé par ' + x.by : '') + ' · la cuisine ou le bar le remet en vente', tone: 'red' });
  }
  for (const [k, o] of Object.entries(st.orders || {})) if (o.bill && o.bill.outdated) alerts.push({ icon: 'receipt_long', text: 'Addition modifiée · ' + orderTitle(k, o), meta: 'À réimprimer avant l’encaissement', tone: 'amber', tid: k });
  for (const b of canc) alerts.push({ icon: 'receipt_long', text: 'Ticket n° ' + b.ticket + ' annulé · ' + money(b.total || 0), meta: (b.cancelReason || '') + (b.cancelledBy ? ' · ' + b.cancelledBy : ''), tone: 'amber' });

  const top: Record<string, { name: string; q: number; a: number; d: 'cuisine' | 'bar' }> = {};
  for (const b of paid) for (const l of b.lines || []) { const t = (top[l.name] ||= { name: l.name, q: 0, a: 0, d: l.dest === 'bar' ? 'bar' : 'cuisine' }); t.q += l.qty; t.a += l.qty * l.unit; }
  const tops = Object.values(top).sort((x, y) => y.a - x.a).slice(0, 6);
  const topMax = Math.max(1, ...tops.map(t => t.a));

  return (
    <div className="dash">
      <div className="dash-kpis">
        {kpis.map(k => (
          <div key={k.label} className="card dash-kpi">
            <span className="dash-kpi-label"><span className={cx('dash-kpi-ic', k.bill && 'bill')}><Icon name={k.icon} /></span>{k.label}</span>
            <b className="tnum">{k.value}</b>
            <span className={cx('small', k.bill ? 'bill-ink' : 'faint')}>{k.sub}</span>
          </div>
        ))}
      </div>
      <div className="dash-grid">
        <section className="card dash-chart">
          <div className="card-head">
            <h3>Ventes par heure · {shift && !shift.closed ? 'ce service' : 'dernier service'}</h3>
            <div className="legend"><span><i className="dot cui" />Cuisine</span><span><i className="dot bar" />Bar</span></div>
          </div>
          <StackChart cols={hours.map(h => ({ key: h.t, x: hh(h.t), tip: hh(h.t) + ' – ' + hh(h.t + 3600000), cui: h.cui, bar: h.bar }))} caption="Ventes par heure" colLabel="Heure" empty="Aucune vente encaissée pour l’instant." />
        </section>
        <section className="card dash-appr">
          <div className="card-head"><h3>À valider</h3><span className="faint small">Demandes d’annulation</span></div>
          {ap.length ? ap.map(({ tid, o, l }) => (
            <div key={tid + l.uid} className="appr">
              <div className="kv"><b>{l.qty} × {l.name}</b><span className="tnum">{money(l.qty * l.unit)}</span></div>
              <span className="muted small">{(l.reqAt ? hm(l.reqAt) + ' · ' : '') + orderTitle(tid, o) + ' · ' + who(o.w) + ' · ' + (l.reason || '')}</span>
              <span className="faint small">{(l.dest === 'bar' ? 'Bar' : 'Cuisine') + ' · ' + (SL[l.prev || ''] || 'en préparation')}</span>
              <div className="appr-btns">
                <Btn variant="outline" size="sm" onClick={() => decide(tid, l.uid, false, who)}>Refuser</Btn>
                <Btn variant="danger" size="sm" onClick={() => decide(tid, l.uid, true, who)}>Accepter l’annulation</Btn>
              </div>
            </div>
          )) : <Empty small icon="task_alt" title="Rien à valider">Les demandes d’annulation des serveurs apparaissent ici.</Empty>}
        </section>
        <section className="card dash-alerts">
          <div className="card-head"><h3>Alertes</h3></div>
          {alerts.map((a, i) => (
            <button key={i} type="button" className={cx('alert-row', a.tid && 'link')} disabled={!a.tid} onClick={() => a.tid && onOpenOrder(a.tid)}>
              <span className={cx('alert-ic', a.tone)}><Icon name={a.icon} /></span>
              <span className="grow"><b>{a.text}</b><span className="muted small">{a.meta}</span></span>
              {a.tid && <Icon name="chevron_right" className="faint" />}
            </button>
          ))}
        </section>
        <section className="card dash-top">
          <div className="card-head"><h3>Meilleures ventes · {shift && !shift.closed ? 'ce service' : 'dernier service'}</h3></div>
          {tops.length ? tops.map(t => (
            <div key={t.name} className="top-row">
              <span className="grow">
                <span className="kv"><b className="ellipsis"><i className={cx('dot', t.d === 'bar' ? 'bar' : 'cui')} />{t.name}</b><span className="top-val"><span className="faint tnum">{t.q} vendu{t.q > 1 ? 's' : ''}</span><b className="tnum">{money(t.a)}</b></span></span>
                <span className="top-bar"><i className={t.d === 'bar' ? 'bar' : 'cui'} style={{ width: Math.max(2, (t.a / topMax) * 100) + '%' }} /></span>
              </span>
            </div>
          )) : <Empty small icon="trending_up" title="Pas encore de ventes">Les articles les plus vendus du service apparaîtront ici.</Empty>}
        </section>
      </div>
    </div>
  );
}
