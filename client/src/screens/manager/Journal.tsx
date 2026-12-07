// Journal d'activité: who did what and when, on every screen, filtered by period, family, person and text.
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { useAppState, useNow } from '../../lib/hooks';
import { hm, plural } from '../../lib/format';
import { businessDay, dayLabel, rangeLabel, rangeOf, type Period } from '../../lib/reports';
import { Btn, Empty, Icon, Seg, cx } from '../../ui/ui';

interface Ev { id: number; at: number; who: string; kind: string; text: string; tid: string }
type Group = '' | 'service' | 'caisse' | 'gestion' | 'stock' | 'depense' | 'autres';
const GROUPS: [Group, string][] = [['', 'Tout'], ['service', 'Service'], ['caisse', 'Caisse'], ['gestion', 'Gestion'], ['stock', 'Stock'], ['depense', 'Dépenses']];
const KIND: Record<string, [string, string]> = {
  send: ['send', 'gray'], kds: ['skillet', 'cui'], call: ['notifications', 'warn'], unavail: ['block', 'bad'], take: ['takeout_dining', 'gray'], qr: ['qr_code_2', 'gray'], web: ['delivery_dining', 'gray'],
  pay: ['payments', 'ok'], discount: ['percent', 'bill'], cancel: ['cancel', 'bad'], shift: ['point_of_sale', 'gray'], out: ['logout', 'warn'], in: ['login', 'ok'], cash: ['payments', 'gray'], tab: ['menu_book', 'bill'],
  mgr: ['admin_panel_settings', 'bill'], menu: ['restaurant_menu', 'gray'], staff: ['badge', 'gray'], floor: ['table_restaurant', 'gray'], settings: ['storefront', 'gray'],
  stock: ['inventory_2', 'bar'], depense: ['receipt_long', 'warn'],
};
const PERIODS: [Period, string][] = [['today', 'Aujourd’hui'], ['yesterday', 'Hier'], ['7', '7 jours'], ['30', '30 jours']];

export function Journal() {
  const st = useAppState();
  const now = useNow(60000);
  const [period, setPeriod] = useState<Period>('today');
  const [group, setGroup] = useState<Group>('');
  const [who, setWho] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ events: Ev[]; more: boolean; people: string[] } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const range = rangeOf(period, now);
  const live = range.to >= businessDay(now) ? (st.log || []).length : 0;

  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 300); return () => clearTimeout(t); }, [text]);

  const url = (before?: number) => '/api/journal?from=' + range.from + '&to=' + range.to + (group ? '&group=' + group : '') + (who ? '&who=' + encodeURIComponent(who) : '') + (q ? '&q=' + encodeURIComponent(q) : '') + (before ? '&before=' + before : '');
  useEffect(() => {
    let gone = false;
    const t = setTimeout(() => {
      api('GET', url()).then(r => {
        if (gone) return;
        if (r.status === 200) { setData(r.data); setErr(''); } else setErr(r.data?.error || 'Journal indisponible');
      });
    }, data ? 150 : 0);
    return () => { gone = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, group, who, q, live]);

  const more = async () => {
    if (!data?.events.length) return;
    setBusy(true);
    const r = await api('GET', url(data.events[data.events.length - 1].id));
    setBusy(false);
    if (r.status === 200) setData(d => d && { ...d, events: d.events.concat(r.data.events), more: r.data.more });
  };

  const days = range.from !== range.to;
  let lastDay = '';
  return (
    <div className="jrn">
      <div className="rep-bar">
        <Seg value={period} onChange={setPeriod} options={PERIODS} />
        <span className="rep-range muted">{rangeLabel(range.from, range.to)}</span>
        <div className="rep-exports jrn-search">
          <Icon name="search" className="faint" />
          <input className="input sm" type="search" placeholder="Table, article, ticket…" value={text} onChange={e => setText(e.target.value)} aria-label="Rechercher dans le journal" />
        </div>
      </div>
      <div className="jrn-filters">
        <Seg value={group} onChange={setGroup} options={GROUPS} />
        <select className="input sm jrn-who" value={who} onChange={e => setWho(e.target.value)} aria-label="Personne">
          <option value="">Tout le monde</option>
          {[...new Set([...(data?.people || []), ...(who ? [who] : [])])].map(p => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <section className="card jrn-list">
        {err && !data ? <Empty icon="cloud_off" title="Journal indisponible">{err}</Empty>
          : !data ? <Empty small icon="hourglass_top" title="Chargement…" />
          : !data.events.length ? <Empty icon="history" title="Rien dans le journal">{q || who || group ? 'Aucune action ne correspond à ces filtres.' : 'Les commandes, encaissements, remises, annulations et changements de la journée apparaîtront ici.'}</Empty>
          : (
            <>
              {data.events.map(e => {
                const d = days ? businessDay(e.at) : '';
                const head = d && d !== lastDay ? (lastDay = d) : '';
                const [icon, tone] = KIND[e.kind] || ['history', 'gray'];
                return (
                  <div key={e.id}>
                    {head && <div className="jrn-day section-label">{dayLabel(head, { weekday: 'long', day: 'numeric', month: 'long' })}</div>}
                    <div className="jrn-row">
                      <span className="tnum faint jrn-at">{hm(e.at)}</span>
                      <span className={cx('jrn-ic', tone)}><Icon name={icon} /></span>
                      <span className="grow jrn-text">{e.text}</span>
                      {e.tid && <span className="pill gray">{e.tid}</span>}
                      <span className="muted jrn-who-n ellipsis">{e.who || '—'}</span>
                    </div>
                  </div>
                );
              })}
              <div className="rep-more">
                {data.more ? <Btn variant="ghost" size="sm" icon="expand_more" onClick={more} disabled={busy}>{busy ? 'Chargement…' : 'Afficher les actions plus anciennes'}</Btn>
                  : <span className="faint small">{plural(data.events.length, 'action', 'actions')}</span>}
              </div>
            </>
          )}
      </section>
    </div>
  );
}
