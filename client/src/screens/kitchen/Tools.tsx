// Kitchen and bar tools: mark items sold out before a ticket runs short, backup printed tickets, and the station's
// low stock with its request to the store (magasin). The print sheet is also used by the cashier.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { getStore, onLive } from '../../lib/store';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { hm, normalize, plural } from '../../lib/format';
import { isOut, isSupplementCat, outLabel, stockMsg, supplements } from '../../lib/soldout';
import { qtyText, readRecipe, type Pack, type Transfer } from '../../lib/stock';
import { tickets, type TLine } from '../../lib/tickets';
import { autoPrintOn, markPrinted, printTickets, setAutoPrint, type TicketCtx } from '../../lib/ticketPrint';
import type { Dest, SoldOut } from '../../lib/types';
import { Btn, Chip, Empty, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';

// ---------- sold out ahead of time ----------
// Two tabs: the dishes (or drinks) and the supplements (the choices offered with a dish, such as « Alloco »).
// Tapping a row asks: « Marquer comme épuisé », or « Pas encore prêt » for a number of minutes. After that time it is
// on sale again by itself (lib/soldout.ts). The bar only marks drinks épuisé: one tap takes a drink off sale, a second
// tap puts it back.
type SoRow = { key: string; name: string; keys: string[]; opt: boolean };
const SOON = [10, 15, 20, 30, 45, 60];

export function SoldOutSheet({ dest, onClose }: { dest: Dest; onClose: () => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore(), me = store.me!, now = useNow(15000);
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'items' | 'sup'>('items');
  const [pick, setPick] = useState<SoRow | null>(null);
  const cats = refs.cats.filter(c => c.dest === dest && !isSupplementCat(c));
  const sups = useMemo(() => supplements(refs.items, refs.cats, dest), [refs.items, refs.cats, dest]);
  const nq = normalize(q.trim());
  const items = refs.items.filter(i => cats.some(c => c.id === i.cat) && (!nq || normalize(i.name).includes(nq)));
  const supList = sups.filter(x => !nq || normalize(x.name).includes(nq));
  const state = (r: SoRow) => r.keys.map(k => st.menu[k]).find(x => isOut(x, now)) || null;
  const outN = Object.values(st.menu || {}).filter(x => isOut(x, now) && x.station === dest).length;
  const where = dest === 'bar' ? 'au bar' : 'en cuisine';

  const save = (r: SoRow, mins: number | null) => {
    if (mins === -1 && r.keys.some(k => st.menu[k]?.stock)) return toast(stockMsg(r.name), true);
    const at = Date.now(), until = mins ? at + mins * 60000 : undefined;
    store.update(d => {
      for (const k of r.keys) {
        if (mins === -1) delete d.menu[k];
        else d.menu[k] = { out: true, at, by: me.short, station: dest, name: r.name, ...(k.startsWith('opt~') ? { opt: true } : {}), ...(until ? { until } : {}) };
      }
      return { kind: 'menu', text: mins === -1 ? r.name + ' remis en vente' : until ? r.name + ' pas encore prêt ' + where + ' · prêt à ' + hm(until) : r.name + ' marqué épuisé ' + where };
    });
    toast(mins === -1 ? r.name + ' remis en vente sur les tablettes'
      : until ? r.name + ' pas encore prêt · de retour en vente à ' + hm(until)
      : r.name + ' épuisé · retiré des tablettes et du menu QR');
    setPick(null);
  };

  if (pick) return <SoldOutChoice row={pick} cur={state(pick)} onBack={() => setPick(null)} onSave={m => save(pick, m)} onClose={onClose} />;

  const bar = dest === 'bar';
  const rowBtn = (r: SoRow) => {
    const x = state(r);
    return (
      <button key={r.key} type="button" className={cx('kds-so-item', x && (x.until ? 'soon' : 'out'))} onClick={() => (bar ? save(r, x ? -1 : null) : setPick(r))} aria-label={r.name + (x ? ' · ' + outLabel(x) : ' · en vente')}>
        <span className="grow kds-so-name">{r.name}</span>
        <span className="kds-so-state"><Icon name={x ? (x.until ? 'schedule' : 'block') : 'check_circle'} />{x ? outLabel(x) : 'En vente'}</span>
      </button>
    );
  };
  const empty = tab === 'items' ? !items.length : !supList.length;
  return (
    <Sheet title={dest === 'bar' ? 'Boissons épuisées' : 'Plats épuisés'} sub={bar ? 'Touchez une boisson pour la marquer épuisée. Touchez-la encore pour la remettre en vente.' : 'Touchez un article : épuisé, ou pas encore prêt pendant quelques minutes.'}
      onClose={onClose} width="wide" headExtra={<TextInput size="sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher" aria-label="Chercher un article" className="kds-so-search" />}
      foot={<><span className="grow faint">{outN ? plural(outN, 'article retiré', 'articles retirés') : 'Tout est en vente'}</span><Btn variant="primary" size="lg" onClick={onClose}>Terminé</Btn></>}>
      <Seg value={tab} onChange={setTab} block options={[
        ['items', <span key="i" className="kds-so-tab"><Icon name={dest === 'bar' ? 'local_bar' : 'restaurant'} />{dest === 'bar' ? 'Boissons' : 'Plats complets'}</span>],
        ['sup', <span key="s" className="kds-so-tab"><Icon name="add_circle" />Suppléments<small className="tnum">{sups.length}</small></span>],
      ]} />
      {empty && (tab === 'items'
        ? <Empty icon="restaurant_menu" title={q ? 'Aucun article' : 'Carte vide'}>{q ? 'Aucun article ne correspond.' : 'Le manager ajoute les plats et boissons dans le back-office, page Carte & prix.'}</Empty>
        : <Empty icon="add_circle" title={q ? 'Aucun supplément' : 'Pas de supplément'}>{q ? 'Aucun supplément ne correspond.' : 'Les suppléments sont les choix proposés avec un plat (accompagnement, garniture). Le manager les ajoute dans Carte & prix.'}</Empty>)}
      {tab === 'items' && cats.map(c => {
        const list = items.filter(i => i.cat === c.id);
        if (!list.length) return null;
        return (
          <div key={c.id} className="kds-so-cat">
            <h3>{c.name}</h3>
            <div className="kds-so-grid">{list.map(i => rowBtn({ key: i.id, name: i.name, keys: [i.id], opt: false }))}</div>
          </div>
        );
      })}
      {tab === 'sup' && supList.length > 0 && (
        <div className="kds-so-cat">
          <h3>Accompagnements et suppléments, pour tous les plats</h3>
          <div className="kds-so-grid">{supList.map(x => rowBtn({ key: x.keys[0], name: x.name, keys: x.keys, opt: true }))}</div>
        </div>
      )}
    </Sheet>
  );
}

/** what to do with one article: sold out, not ready yet for some minutes, or back on sale */
function SoldOutChoice({ row, cur, onBack, onSave, onClose }: { row: SoRow; cur: SoldOut | null; onBack: () => void; onSave: (mins: number | null) => void; onClose: () => void }) {
  const [mode, setMode] = useState<'out' | 'soon'>(cur?.until ? 'soon' : 'out');
  const [mins, setMins] = useState(() => (cur?.until ? String(Math.max(1, Math.round((cur.until - Date.now()) / 60000))) : '15'));
  const n = Math.round(Number(mins));
  const okMins = Number.isFinite(n) && n >= 1 && n <= 720;
  return (
    <Sheet title={row.name} sub={cur ? (cur.until ? 'Pas encore prêt · ' + outLabel(cur) : 'Épuisé depuis ' + hm(cur.at)) : row.opt ? 'Supplément · en vente' : 'En vente'} onClose={onClose} width="narrow"
      foot={<>
        <Btn variant="ghost" size="lg" icon="arrow_back" onClick={onBack}>Retour</Btn>
        <span className="grow" />
        <Btn variant="primary" size="lg" disabled={mode === 'soon' && !okMins} onClick={() => onSave(mode === 'soon' ? n : null)}>
          {mode === 'soon' ? (okMins ? 'Prêt dans ' + n + ' min' : 'Indiquez les minutes') : 'Marquer épuisé'}
        </Btn>
      </>}>
      {cur && <Btn variant="outline" size="lg" icon="check_circle" className="kds-so-back" onClick={() => onSave(-1)}>Remettre en vente maintenant</Btn>}
      <div className="kds-so-modes">
        <button type="button" className={cx('kds-so-mode', mode === 'out' && 'on')} onClick={() => setMode('out')} aria-pressed={mode === 'out'}>
          <Icon name="block" /><span><b>Marquer comme épuisé</b><small>Retiré jusqu’à ce que vous le remettiez en vente.</small></span>
        </button>
        <button type="button" className={cx('kds-so-mode', mode === 'soon' && 'on')} onClick={() => setMode('soon')} aria-pressed={mode === 'soon'}>
          <Icon name="schedule" /><span><b>Pas encore prêt</b><small>Revient en vente tout seul après le temps choisi.</small></span>
        </button>
      </div>
      {mode === 'soon' && (
        <div className="kds-so-time">
          <span className="muted">Prêt dans combien de minutes ?</span>
          <div className="chips">{SOON.map(m => <Chip key={m} on={n === m} onClick={() => setMins(String(m))}>{m} min</Chip>)}</div>
          <label className="kds-so-mins">
            <TextInput value={mins} inputMode="numeric" onChange={e => setMins(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} aria-label="Minutes avant que ce soit prêt" />
            <span>minutes{okMins ? ' · de retour en vente à ' + hm(Date.now() + n * 60000) : ''}</span>
          </label>
        </div>
      )}
    </Sheet>
  );
}

// ---------- backup printed tickets ----------
export function useTicketCtx(): (station: Dest) => TicketCtx {
  const refs = useRefs();
  return useCallback((station: Dest) => ({ station, zoneOf: refs.zoneOfTable, waiterOf: (id: string | null) => refs.person(id)?.short || '' }), [refs]);
}

/** `where` keeps the kitchen screen's choice apart from the cashier's on a device that shows both */
export function PrintSheet({ stations, where, onClose, onChange }: { stations: Dest[]; where: 'kds' | 'caisse'; onClose: () => void; onChange?: () => void }) {
  const st = useAppState(), ctx = useTicketCtx();
  const [station, setStation] = useState<Dest>(stations[0]);
  const [, redraw] = useState(0);
  const on = autoPrintOn(station, where);
  const open = tickets(st, station).filter(t => t.status !== 'ready').sort((a, b) => a.sentAt - b.sentAt);
  const name = station === 'bar' ? 'du bar' : 'de la cuisine';
  const toggle = () => { setAutoPrint(st, station, where, !on); redraw(n => n + 1); onChange?.(); toast(!on ? 'Les nouveaux bons ' + name + ' seront imprimés ici' : 'Impression automatique arrêtée'); };
  const printAll = () => { printTickets(open, ctx(station)); markPrinted(station, open); };
  return (
    <Sheet title="Bons imprimés" sub={where === 'caisse' ? 'Si l’écran de la cuisine ou du bar tombe en panne, ses bons sortent sur l’imprimante de la caisse.' : 'Des bons papier en secours, si l’écran tombe en panne pendant le service.'}
      onClose={onClose} width="narrow" foot={<Btn variant="primary" size="lg" onClick={onClose}>Fermer</Btn>}>
      {stations.length > 1 && <Seg block value={station} onChange={setStation} options={[['cuisine', 'Cuisine'], ['bar', 'Bar']]} />}
      <button type="button" className={cx('kds-print-auto', on && 'on')} onClick={toggle} aria-pressed={on}>
        <Icon name={on ? 'print' : 'print_disabled'} />
        <span className="grow"><b>Imprimer chaque nouveau bon {name}</b><small className="muted">{on ? 'Activé sur cet appareil : chaque bon sort dès qu’il arrive.' : 'Désactivé sur cet appareil.'}</small></span>
        <span className={cx('kds-switch', on && 'on')} aria-hidden="true"><i /></span>
      </button>
      <Btn variant="outline" size="lg" icon="print" block disabled={!open.length} onClick={printAll}>
        {open.length ? 'Imprimer ' + plural(open.length, 'bon en cours', 'bons en cours') : 'Aucun bon en cours'}
      </Btn>
      <p className="faint kds-print-hint"><Icon name="info" size={18} />L’imprimante ticket 80 mm de cet appareil est utilisée. Pour imprimer sans fenêtre de confirmation, lancez le navigateur en mode kiosque avec l’impression silencieuse.</p>
    </Sheet>
  );
}

// ---------- the station's stock ----------
export interface StationArt { id: string; name: string; unit: string; buy: Pack | null; use: { unit: 'cl'; n: number } | null; min: number; qty: number }
export interface StationStock { loc: 'bar' | 'cui'; arts: StationArt[]; transfers: Transfer[] }

/** the station's own stock, reloaded when the server says the stock changed; null when the account cannot read it */
export function useStationStock(loc: 'bar' | 'cui'): { data: StationStock | null; reload: () => void } {
  const [data, setData] = useState<StationStock | null>(null);
  const reload = useCallback(() => {
    void api('GET', '/api/stock/station?loc=' + loc).then(r => { if (r.status === 200 && r.data && Array.isArray(r.data.arts)) setData(r.data); }).catch(() => {});
  }, [loc]);
  useEffect(() => { reload(); return onLive(() => reload()); }, [reload]);
  return { data, reload };
}

/** « Stock cuisine : 4 pièces » under a ticket line: the first article of the dish's fiche technique */
export function useLineStock(data: StationStock | null): (l: TLine) => { text: string; low: boolean } | null {
  const refs = useRefs();
  return useMemo(() => {
    const by = new Map((data?.arts || []).map(a => [a.id, a]));
    return (l: TLine) => {
      if (!data) return null;
      const r = readRecipe(refs.byId[l.id]?.recipe);
      const ings = (l.variant && r.v?.[l.variant]?.length ? r.v[l.variant] : r.base) || [];
      const a = ings.length ? by.get(ings[0][0]) : undefined;
      if (!a) return null;
      return { text: 'Stock ' + (data.loc === 'bar' ? 'bar' : 'cuisine') + ' : ' + qtyText(a, a.qty), low: a.min > 0 && a.qty <= a.min };
    };
  }, [data, refs]);
}

export function LowStockBar({ data, cu, onAsked }: { data: StationStock; cu: boolean; onAsked: () => void }) {
  const [busy, setBusy] = useState(false);
  const low = data.arts.filter(a => a.min > 0 && a.qty < a.min);
  const asked = data.transfers.find(t => t.status === 'requested'), coming = data.transfers.find(t => t.status === 'sent');
  if (!low.length && !coming) return null;
  const ask = async () => {
    if (busy) return;
    setBusy(true);
    const r = await api('POST', '/api/stock/station/request', { loc: data.loc }).catch(() => ({ status: 0, data: null }));
    setBusy(false);
    if (r.status === 200 && r.data) {
      toast(r.data.already ? 'Demande ' + r.data.id + ' déjà en attente au magasin' : 'Demande ' + r.data.id + ' envoyée au magasinier · ' + plural(r.data.n, 'article', 'articles'));
      onAsked();
    } else toast((r.data && r.data.error) || 'Serveur injoignable, réessayez', true);
  };
  return (
    <div className={cx('kds-low', !low.length && 'calm')}>
      <span className="kds-low-ic"><Icon name="inventory_2" /></span>
      <span className="grow kds-low-text">
        {low.length > 0 && <><b>{cu ? 'Stock bas en cuisine' : 'Stock bas au bar'}</b><span className="ellipsis">{low.map(a => a.name + ' (' + qtyText(a, a.qty) + ')').join(' · ')}</span></>}
        {coming && <span className="kds-low-coming"><Icon name="local_shipping" size={18} />{coming.id} envoyé par le magasin{coming.sentAt ? ' à ' + hm(coming.sentAt) : ''} · à réceptionner</span>}
      </span>
      {low.length > 0 && (asked
        ? <span className="kds-low-asked"><Icon name="schedule" size={18} />Demande {asked.id} en attente au magasin depuis {hm(asked.at)}</span>
        : <Btn variant="danger-outline" size="md" onClick={ask} disabled={busy}>Demander un transfert du magasin</Btn>)}
    </div>
  );
}

export function StockNote({ s }: { s: { text: string; low: boolean } | null }) {
  if (!s) return null;
  return <span className={cx('kds-stock', s.low && 'low')}>{s.text}{s.low ? ' · bas' : ''}</span>;
}
