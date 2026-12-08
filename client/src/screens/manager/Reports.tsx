// Ventes & rapports: revenue per day, profit and loss statement, sales by category and by item, Excel and PDF exports.
import { useEffect, useMemo, useState } from 'react';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { fmt, money, plural } from '../../lib/format';
import { toast } from '../../lib/toast';
import { METHOD_LABEL, PERIODS, businessDay, daysBetween, dayLabel, fetchReport, fetchTickets, pct, pnl, pnlTotals, rangeLabel, rangeOf, signed, type Period, type Report } from '../../lib/reports';
import { Btn, Empty, Icon, Seg, cx } from '../../ui/ui';
import { StackChart } from './charts';
import { fetchExpenses } from '../../lib/expenses';
import { exportXlsx, printReport, reportHtml } from './reportExport';
import { fetchLateSales, type LateSale } from '../../lib/lateSales';
import { LateSaleSheet, LateSalesCard } from './LateSales';

const SHOWN_ITEMS = 12;

export function Reports() {
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(60000);
  const [period, setPeriod] = useState<Period>(() => (sessionStorage.getItem('av-rep-period') as Period) || '7');
  const [custom, setCustom] = useState<{ from: string; to: string }>(() => { const t = businessDay(); return { from: t.slice(0, 8) + '01', to: t }; });
  const range = rangeOf(period, now, custom);
  const [rep, setRep] = useState<Report | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');
  const [allItems, setAllItems] = useState(false);
  const [adding, setAdding] = useState(false);
  const [late, setLate] = useState<LateSale[]>([]);
  const [tick, setTick] = useState(0);

  // sales typed in afterwards: listed below the report; adding or cancelling one recomputes the report
  useEffect(() => { let gone = false; fetchLateSales().then(s => { if (!gone) setLate(s); }, () => {}); return () => { gone = true; }; }, [tick]);

  // a new or cancelled ticket refreshes a report that covers today
  const paidKey = (st.paid || []).map(b => b.id + b.status).join();
  const live = range.to >= businessDay(now);
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      fetchReport(range.from, range.to).then(r => { if (!gone) { setRep(r); setErr(''); } }, e => { if (!gone) setErr(e.message); });
    }, rep ? 250 : 0);
    return () => { gone = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, live ? paidKey : '', tick]);

  const pick = (p: Period) => { setPeriod(p); sessionStorage.setItem('av-rep-period', p); };
  const shown = rep && rep.from === range.from && rep.to === range.to ? rep : null;
  const who = (id: string | null) => refs.person(id)?.short || id || '—';

  const onXlsx = async () => {
    if (!shown) return;
    setBusy('xlsx');
    try {
      const [tickets, exp] = await Promise.all([fetchTickets(shown.from, shown.to), fetchExpenses(shown.from, shown.to)]);
      exportXlsx(shown, tickets, st.settings || {}, who, exp.expenses);
      toast('Rapport exporté en Excel · ventes, marges et dépenses');
    }
    catch (e) { toast((e as Error).message || 'Export impossible', true); }
    finally { setBusy(''); }
  };
  const onPdf = () => {
    if (!shown) return;
    setBusy('pdf');
    try { printReport(reportHtml(shown, st.settings || {})); toast('Choisissez « Enregistrer au format PDF » dans la fenêtre d’impression'); }
    catch { toast('Impression impossible', true); }
    finally { setTimeout(() => setBusy(''), 800); }
  };

  return (
    <div className="rep">
      <div className="rep-bar">
        <Seg value={period} onChange={pick} options={PERIODS} />
        {period === 'custom' && (
          <div className="rep-dates">
            <label className="sr-only" htmlFor="rep-from">Du</label>
            <input id="rep-from" type="date" className="input sm" value={custom.from} max={custom.to} onChange={e => e.target.value && setCustom(c => ({ ...c, from: e.target.value }))} />
            <span className="faint">au</span>
            <label className="sr-only" htmlFor="rep-to">Au</label>
            <input id="rep-to" type="date" className="input sm" value={custom.to} min={custom.from} onChange={e => e.target.value && setCustom(c => ({ ...c, to: e.target.value }))} />
          </div>
        )}
        <span className="rep-range muted">{rangeLabel(range.from, range.to)}{daysBetween(range.from, range.to) > 1 ? ' · ' + daysBetween(range.from, range.to) + ' jours' : ''}</span>
        <div className="rep-exports">
          <Btn variant="outline" size="sm" icon="add" onClick={() => setAdding(true)}>Ajouter une vente</Btn>
          <Btn variant="outline" size="sm" icon="table_view" onClick={onXlsx} disabled={!shown || !!busy}>{busy === 'xlsx' ? 'Export…' : 'Excel'}</Btn>
          <Btn variant="outline" size="sm" icon="picture_as_pdf" onClick={onPdf} disabled={!shown || !!busy}>PDF</Btn>
        </div>
      </div>

      {err && !shown ? (
        <div className="card"><Empty icon="cloud_off" title="Rapport indisponible" action={<Btn variant="outline" size="sm" onClick={() => { setErr(''); setRep(null); fetchReport(range.from, range.to).then(setRep, e => setErr(e.message)); }}>Réessayer</Btn>}>{err}</Empty></div>
      ) : !shown ? (
        <div className="card rep-loading"><Empty icon="hourglass_top" title="Calcul du rapport…" small /></div>
      ) : <ReportBody r={shown} allItems={allItems} onAllItems={() => setAllItems(x => !x)} />}
      <LateSalesCard sales={late} onChanged={() => setTick(t => t + 1)} />
      {adding && <LateSaleSheet onClose={() => setAdding(false)} onSaved={s => { setAdding(false); setTick(t => t + 1); toast('Vente enregistrée · ticket ' + (s.ticket || '') + ' · ' + money(s.total)); }} />}
    </div>
  );
}

function ReportBody({ r, allItems, onAllItems }: { r: Report; allItems: boolean; onAllItems: () => void }) {
  const t = r.totals, gross = t.cui + t.bar;
  const k = pnlTotals(r);
  const kpis = [
    { icon: 'payments', label: 'Chiffre d’affaires TTC', value: money(t.net), sub: plural(t.tickets, 'ticket', 'tickets') + ' · moyen ' + money(t.tickets ? t.net / t.tickets : 0) + ' · ' + plural(t.covers, 'couvert', 'couverts') },
    { icon: 'trending_up', label: 'Marge brute', value: (k.gross < 0 ? '−' : '') + money(Math.abs(k.gross)), sub: pct(k.gross, t.ht) + ' du CA HT (' + money(t.ht) + ')', tone: k.gross < 0 ? 'bad' : '' },
    { icon: 'receipt_long', label: 'Charges', value: money(k.charges), sub: 'dont salaires ' + money(k.payroll), tone: '' },
    { icon: 'account_balance', label: 'Résultat', value: (k.result < 0 ? '−' : '') + money(Math.abs(k.result)), sub: pct(k.result, t.ht) + ' du CA HT', tone: k.result < 0 ? 'bad' : 'ok' },
  ];
  const cols = useMemo(() => r.days.map(d => ({ key: d.day, x: r.days.length > 10 ? dayLabel(d.day, { day: 'numeric', month: 'short' }) : dayLabel(d.day, { weekday: 'short', day: 'numeric' }), tip: dayLabel(d.day, { weekday: 'long', day: 'numeric', month: 'long' }), cui: d.cui, bar: d.bar })), [r]);
  const catMax = Math.max(1, ...r.cats.map(c => c.amount));
  const methods = Object.entries(r.methods).sort((a, b) => b[1] - a[1]);
  const items = allItems ? r.items : r.items.slice(0, SHOWN_ITEMS);

  return (
    <>
      <div className="dash-kpis">
        {kpis.map(x => (
          <div key={x.label} className="card dash-kpi">
            <span className="dash-kpi-label"><span className="dash-kpi-ic"><Icon name={x.icon} /></span>{x.label}</span>
            <b className={cx('tnum', x.tone === 'bad' && 'bad-ink', x.tone === 'ok' && 'ok-ink')}>{x.value}</b>
            <span className="small faint">{x.sub}</span>
          </div>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Chiffre d’affaires par jour</h3>
          <div className="legend"><span><i className="dot cui" />Cuisine {money(t.cui)}</span><span><i className="dot bar" />Bar {money(t.bar)}</span></div>
        </div>
        <StackChart cols={cols} caption="Chiffre d’affaires par jour" colLabel="Journée" empty="Aucune vente encaissée sur cette période." />
      </section>

      <div className="rep-grid">
        <section className="card rep-pnl">
          <div className="card-head"><h3>Compte de résultat</h3><span className="faint small">{rangeLabel(r.from, r.to)}</span></div>
          {pnl(r).map(l => (
            <div key={l.label} className={cx('rep-line', l.total && 'tot', l.sign === -1 && 'minus')}>
              <span>{l.label}</span><span className="tnum">{signed(l, money)}</span>
            </div>
          ))}
          <p className="rep-note faint small">
            Coûts d’après les fiches techniques et les sorties de stock ; charges d’après la page Dépenses.
            {k.suppliers > 0 && ' Les paiements aux fournisseurs de boissons (' + money(k.suppliers) + ') ne sont pas comptés : les boissons coûtent ce qui sort du stock du bar.'}
            {t.cancelled.n > 0 && ' ' + plural(t.cancelled.n, 'ticket annulé', 'tickets annulés') + ' après encaissement (' + money(t.cancelled.amount) + '), hors chiffre d’affaires.'}
            {' '}Une journée va de {r.dayStart} h à {r.dayStart} h le lendemain.
          </p>
        </section>

        <div className="rep-side">
          <section className="card rep-cats">
            <div className="card-head"><h3>Ventes par catégorie</h3></div>
            {r.cats.length ? r.cats.map(c => (
              <div key={c.id} className="rep-cat">
                <div className="kv"><b className="ellipsis"><i className={cx('dot', c.dest === 'bar' ? 'bar' : 'cui')} />{c.name}</b><span className="tnum muted">{money(c.amount)} · {pct(c.amount, gross)}</span></div>
                <span className="top-bar"><i className={c.dest === 'bar' ? 'bar' : 'cui'} style={{ width: Math.max(2, (c.amount / catMax) * 100) + '%' }} /></span>
              </div>
            )) : <Empty small icon="category" title="Pas encore de ventes">Les ventes par catégorie de la carte apparaîtront ici.</Empty>}
          </section>
          {methods.length > 1 && (
            <section className="card">
              <div className="card-head"><h3>Encaissements par mode</h3></div>
              {methods.map(([m, v]) => <div key={m} className="rep-line"><span>{METHOD_LABEL[m] || m}</span><span className="tnum">{money(v)}</span></div>)}
            </section>
          )}
        </div>
      </div>

      <section className="card rep-items">
        <div className="card-head"><h3>Articles vendus</h3><span className="faint small">{plural(r.items.length, 'article', 'articles')}</span></div>
        {r.items.length ? (
          <>
            <div className="rep-item head"><span>Article</span><span>Catégorie</span><span className="n">Quantité</span><span className="n">Montant</span><span className="n">Part</span></div>
            {items.map(i => (
              <div key={i.cat + i.id + i.name} className="rep-item">
                <b className="ellipsis"><i className={cx('dot', i.dest === 'bar' ? 'bar' : 'cui')} />{i.name}</b>
                <span className="muted ellipsis">{r.cats.find(c => c.id === i.cat)?.name || '—'}</span>
                <span className="n tnum">{String(Math.round(i.qty * 100) / 100).replace('.', ',')}</span>
                <span className="n tnum"><b>{fmt(i.amount)} F</b></span>
                <span className="n tnum faint">{pct(i.amount, gross)}</span>
              </div>
            ))}
            {r.items.length > SHOWN_ITEMS && <div className="rep-more"><Btn variant="ghost" size="sm" icon={allItems ? 'expand_less' : 'expand_more'} onClick={onAllItems}>{allItems ? 'Afficher moins' : 'Afficher les ' + r.items.length + ' articles'}</Btn></div>}
          </>
        ) : <Empty small icon="restaurant_menu" title="Aucun article vendu">Les articles encaissés sur la période apparaîtront ici.</Empty>}
      </section>
    </>
  );
}
