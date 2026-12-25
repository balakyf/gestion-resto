// Temps de service: what the kitchen and bar timers say once the tables have paid. One station at a time.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNow, useRefs } from '../../lib/hooks';
import { dateFr, fmt, hm, plural } from '../../lib/format';
import { orderTitle } from '../../lib/refs';
import { DAY_START, PERIODS, businessDay, dayLabel, pct, rangeLabel, rangeOf, type Period } from '../../lib/reports';
import { evolution, fetchTimes, fmtMin, type ItemTime, type OrderKind, type Times as Data } from '../../lib/times';
import type { Dest } from '../../lib/types';
import { Btn, Empty, Icon, Seg, cx } from '../../ui/ui';
import { MinuteChart, type MinuteCol } from './charts';
import './times.css';

const SHOWN = 12;
/** under this many times, « irregular » means nothing */
const ENOUGH = 5;
const DAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const KIND: Record<OrderKind, string> = { table: 'À table', qr: 'À table, commande par QR', take: 'À emporter', deliv: 'Livraison' };
const saved = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const keep = (k: string, v: string) => { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } };

export function Times() {
  const now = useNow(60000);
  const [dest, setDest] = useState<Dest>(() => (saved('av-times-dest') === 'bar' ? 'bar' : 'cuisine'));
  const [period, setPeriod] = useState<Period>(() => (saved('av-times-period') as Period) || '7');
  const [custom, setCustom] = useState(() => { const t = businessDay(); return { from: t.slice(0, 8) + '01', to: t }; });
  const range = rangeOf(period, now, custom);
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [again, setAgain] = useState(0);
  // kept here, so changing the period does not reset them
  const [view, setView] = useState<View>('hour');
  const [sort, setSort] = useState<Sort>('slow');

  // a period that covers today is read again every minute
  const live = range.to >= businessDay(now) ? now : 0;
  useEffect(() => {
    let gone = false;
    fetchTimes(range.from, range.to, dest).then(d => { if (!gone) { setData(d); setErr(''); } }, e => { if (!gone) setErr(e.message); });
    return () => { gone = true; };
  }, [range.from, range.to, dest, live, again]);

  const shown = data && data.from === range.from && data.to === range.to && data.station === dest ? data : null;
  const what = dest === 'bar' ? 'boisson' : 'plat', fem = dest === 'bar' ? 'e' : '';

  return (
    <div className="rep">
      <div className="rep-bar">
        <Seg value={dest} onChange={d => { setDest(d); keep('av-times-dest', d); }} options={[['cuisine', <><Icon name="skillet" />Cuisine</>], ['bar', <><Icon name="local_bar" />Bar</>]]} />
        <Seg value={period} onChange={p => { setPeriod(p); keep('av-times-period', p); }} options={PERIODS} />
        {period === 'custom' && (
          <div className="rep-dates">
            <input type="date" aria-label="Du" className="input sm" value={custom.from} max={custom.to} onChange={e => e.target.value && setCustom(c => ({ ...c, from: e.target.value }))} />
            <span className="faint">au</span>
            <input type="date" aria-label="Au" className="input sm" value={custom.to} min={custom.from} onChange={e => e.target.value && setCustom(c => ({ ...c, to: e.target.value }))} />
          </div>
        )}
        <span className="rep-range muted">{rangeLabel(range.from, range.to)}</span>
      </div>
      {!shown ? (
        <div className="card rep-loading">
          {err ? <Empty icon="cloud_off" title="Temps indisponibles" action={<Btn variant="outline" size="sm" onClick={() => { setErr(''); setAgain(n => n + 1); }}>Réessayer</Btn>}>{err}</Empty>
            : <Empty icon="hourglass_top" title="Calcul des temps…" small />}
        </div>
      ) : (
        <>
          {!!shown.since && businessDay(shown.since) > range.from && <Note icon="info">Les temps sont enregistrés depuis le {dateFr(shown.since, { day: 'numeric', month: 'long', year: 'numeric' })}. Il n’y a rien avant cette date.</Note>}
          {shown.total.forgotten > 0 && <Note icon="touch_app">{plural(shown.total.forgotten, what + ' n’a pas été marqué' + fem, what + 's n’ont pas été marqué' + fem + 's')} « Prêt » dans les 3 heures. Ces oublis ne comptent pas dans les chiffres.</Note>}
          {shown.total.n ? <Body d={shown} what={what} view={view} onView={setView} sort={sort} onSort={setSort} /> : (
            <div className="card rep-loading"><Empty icon="timer" title="Aucun temps mesuré sur cette période">Les temps apparaissent dès qu’un {what === 'plat' ? 'plat est marqué « Prêt » en cuisine' : 'verre ou une bouteille est marqué « Prêt » au bar'}.</Empty></div>
          )}
        </>
      )}
    </div>
  );
}

const Note = ({ icon, children }: { icon: string; children: ReactNode }) => <p className="tms-note"><Icon name={icon} /><span>{children}</span></p>;
const Line = ({ label, children }: { label: ReactNode; children: ReactNode }) => <div className="rep-line"><span>{label}</span><span className="tnum">{children}</span></div>;

type View = 'hour' | 'weekday' | 'time';
type Sort = 'slow' | 'fast' | 'odd';
const SORTS: Record<Sort, (a: ItemTime, b: ItemTime) => number> = { slow: (a, b) => b.avg - a.avg, fast: (a, b) => a.avg - b.avg, odd: (a, b) => (b.hi - b.lo) - (a.hi - a.lo) };

function Body({ d, what, view, onView, sort, onSort }: { d: Data; what: string; view: View; onView: (v: View) => void; sort: Sort; onSort: (s: Sort) => void }) {
  const refs = useRefs(), t = d.total, dest = d.station, e = dest === 'bar' ? 'e' : ''; // « boissons » is feminine
  const [all, setAll] = useState(false);
  const who = (id: string | null) => refs.person(id)?.short || (id ? id : 'Client');
  const cols = useMemo(() => colsOf(d, view), [d, view]);
  const items = (sort === 'odd' ? d.items.filter(i => i.n >= ENOUGH) : d.items.slice()).sort(SORTS[sort]);
  const kpis = [
    { icon: 'timer', label: 'De l’envoi à « Prêt »', value: fmtMin(t.avg), sub: 'en moyenne, sur ' + fmt(t.n) + ' ' + what + (t.n > 1 ? 's' : ''), tone: '' },
    { icon: 'task_alt', label: 'Prêt' + e + 's à temps', value: pct(t.onTime, t.n), sub: t.late ? t.bitLate + ' un peu en retard · ' + t.veryLate + ' très en retard' : 'aucun retard', tone: '' },
    { icon: 'hourglass_top', label: 'Attente avant « Accepter »', value: fmtMin(t.accept), sub: 'puis ' + fmtMin(t.prep) + ' de préparation', tone: '' },
    { icon: 'room_service', label: 'De « Prêt » à « Servi »', value: fmtMin(t.serve), sub: d.counter ? plural(d.counter, 'resté' + e, 'resté' + e + 's') + ' plus de 6 min au comptoir' : 'rien n’est resté au comptoir', tone: '' },
  ];
  return (
    <>
      <div className="dash-kpis">
        {kpis.map(k => (
          <div key={k.label} className="card dash-kpi">
            <span className="dash-kpi-label"><span className="dash-kpi-ic"><Icon name={k.icon} /></span>{k.label}</span>
            <b className="tnum">{k.value}</b>
            <span className="small faint">{k.sub}</span>
          </div>
        ))}
      </div>

      <section className="card">
        <div className="card-head">
          <h3>Temps moyen, de l’envoi à « Prêt »</h3>
          <Seg value={view} onChange={onView} options={[['hour', 'Par heure'], ['weekday', 'Par jour'], ['time', 'Évolution']]} />
        </div>
        <MinuteChart cols={cols} dest={dest} caption="Temps moyen de l’envoi à « Prêt »" colLabel={view === 'hour' ? 'Heure d’envoi' : view === 'weekday' ? 'Jour' : 'Période'} />
      </section>

      <section className="card">
        <div className="card-head">
          <h3>{dest === 'bar' ? 'Boissons' : 'Plats'}</h3>
          <Seg value={sort} onChange={onSort} options={[['slow', 'Plus lent' + e + 's'], ['fast', 'Plus rapides'], ['odd', dest === 'bar' ? 'Plus irrégulières' : 'Plus irréguliers']]} />
        </div>
        {items.length ? (
          <>
            <div className="tms-row tms-dish head"><span>{dest === 'bar' ? 'Boisson' : 'Plat'}</span><span>Catégorie</span><span className="n">Fois</span><span className="n">Moyenne</span><span className="n">D’habitude</span><span className="n">Limite</span><span className="n">En retard</span></div>
            {(all ? items : items.slice(0, SHOWN)).map(i => (
              <div key={i.id + i.name} className="tms-row tms-dish">
                <b className="ellipsis">{i.name}</b>
                <span className="muted ellipsis">{i.cat || '—'}</span>
                <span className="n tnum">{i.n}</span>
                <b className={cx('n tnum', i.avg >= i.limit && 'bad-ink')}>{fmtMin(i.avg)}</b>
                <span className="n tnum muted">{Math.round(i.lo) === Math.round(i.hi) ? fmtMin(i.hi) : Math.round(i.lo) + ' à ' + fmtMin(Math.round(i.hi))}</span>
                <span className="n tnum faint">{i.limit} min</span>
                <span className={cx('n tnum', i.late > 0 && 'bad-ink')}>{pct(i.late, i.n)}</span>
              </div>
            ))}
            {items.length > SHOWN && <div className="rep-more"><Btn variant="ghost" size="sm" icon={all ? 'expand_less' : 'expand_more'} onClick={() => setAll(x => !x)}>{all ? 'Afficher moins' : 'Tout afficher (' + items.length + ')'}</Btn></div>}
          </>
        ) : <Empty small icon="timer" title="Pas encore assez de commandes">Il faut au moins {ENOUGH} fois {dest === 'bar' ? 'la même boisson' : 'le même plat'} pour voir si le temps change beaucoup.</Empty>}
        <p className="rep-note faint small">« D’habitude » : 8 fois sur 10, le temps est entre ces deux valeurs. La limite se règle dans Carte & prix, pour chaque catégorie.</p>
      </section>

      <div className="rep-grid">
        <div className="rep-side">
          <section className="card">
            <div className="card-head"><h3>Plus gros retards</h3></div>
            {d.worst.length ? (
              <>
                <div className="tms-row worst head"><span>{dest === 'bar' ? 'Boisson' : 'Plat'}</span><span>Commande</span><span>Quand</span><span>Serveur</span><span className="n">Temps</span></div>
                {d.worst.map((x, i) => (
                  <div key={i} className="tms-row worst">
                    <b className="ellipsis">{x.name}</b>
                    <span className="ellipsis">{orderTitle(x.tid, { kind: x.kind })}</span>
                    <span className="muted tnum">{dateFr(x.at, { day: '2-digit', month: '2-digit' }) + ' · ' + hm(x.at)}</span>
                    <span className="muted ellipsis">{who(x.w)}</span>
                    <b className="n tnum bad-ink" title={'Limite : ' + x.limit + ' min'}>{fmtMin(x.mins)}</b>
                  </div>
                ))}
              </>
            ) : <Empty small icon="task_alt" title="Aucun retard">Tout a été prêt avant la limite.</Empty>}
          </section>
          <section className="card">
            <div className="card-head"><h3>Serveurs, de « Prêt » à « Servi »</h3></div>
            {d.waiters.length ? (
              <>
                <div className="tms-row waiter head"><span>Serveur</span><span className="n">Fois</span><span className="n">Moyenne</span><span className="n">+ de 6 min</span></div>
                {d.waiters.map(w => (
                  <div key={w.w} className="tms-row waiter">
                    <b className="ellipsis">{who(w.w)}</b><span className="n tnum">{w.n}</span><b className="n tnum">{fmtMin(w.serve)}</b><span className={cx('n tnum', w.long > 0 && 'bad-ink')}>{w.long}</span>
                  </div>
                ))}
              </>
            ) : <Empty small icon="room_service" title="Aucun « Servi » sur la période">Le serveur doit toucher « Servi » sur sa tablette.</Empty>}
          </section>
        </div>

        <div className="rep-side">
          <section className="card">
            <div className="card-head"><h3>Par catégorie</h3></div>
            {d.cats.map(c => <Line key={c.id} label={c.name}><b className={cx(c.avg >= c.limit && 'bad-ink')}>{fmtMin(c.avg)}</b> <span className="faint">· limite {c.limit} min</span></Line>)}
          </section>
          <section className="card">
            <div className="card-head"><h3>Attente du client</h3></div>
            {t.wait != null && <Line label="De l’envoi à « Servi »"><b>{fmtMin(t.wait)}</b></Line>}
            {d.firstLast.avg != null && <Line label={'Entre le premier et le dernier ' + (dest === 'bar' ? 'verre' : 'plat') + ' prêt d’une commande'}><b>{fmtMin(d.firstLast.avg)}</b></Line>}
            {d.kinds.map(k => <Line key={k.kind} label={KIND[k.kind] + ', jusqu’à « Prêt »'}><b>{fmtMin(k.avg)}</b> <span className="faint">· {k.n} fois</span></Line>)}
          </section>
          <section className="card">
            <div className="card-head"><h3>Annulations</h3></div>
            <Line label={`Annulé${e}s avant d’être prêt${e}s`}><b>{d.cancels.before}</b>{d.cancels.waited != null && <span className="faint"> · après {fmtMin(d.cancels.waited)}</span>}</Line>
            <Line label={`Annulé${e}s après « Prêt »`}><b>{d.cancels.after}</b></Line>
            <Line label={`Refusé${e}s, car indisponibles`}><b>{d.cancels.unavail}</b></Line>
          </section>
        </div>
      </div>
    </>
  );
}

function colsOf(d: Data, view: View): MinuteCol[] {
  if (view === 'weekday') return DAYS.map((name, i) => { const s = d.weekdays.find(x => x.d === i + 1); return { key: i, x: name.slice(0, 3), tip: name, avg: s?.avg ?? null, n: s?.n || 0, late: s?.late || 0 }; });
  if (view === 'time') {
    const e = evolution(d.days, d.from, d.to);
    return e.points.map(p => ({
      ...p, x: dayLabel(p.key, e.step === 'month' ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' }),
      tip: e.step === 'week' ? 'Semaine du ' + dayLabel(p.key, { day: 'numeric', month: 'long' }) : dayLabel(p.key, e.step === 'month' ? { month: 'long', year: 'numeric' } : { weekday: 'long', day: 'numeric', month: 'long' }),
    }));
  }
  // every hour between the first and the last one, in the order of a service (05:00 to 05:00)
  const at = (h: number) => (h + 24 - DAY_START) % 24, from = at(d.hours[0].h), to = at(d.hours[d.hours.length - 1].h);
  return Array.from({ length: to - from + 1 }, (_, i) => {
    const h = (from + i + DAY_START) % 24, s = d.hours.find(x => x.h === h);
    return { key: h, x: h + ' h', tip: 'Envoyé entre ' + h + ' h et ' + ((h + 1) % 24) + ' h', avg: s?.avg ?? null, n: s?.n || 0, late: s?.late || 0 };
  });
}
