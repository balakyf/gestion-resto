// Kitchen and bar tools: mark items sold out before a ticket runs short, backup printed tickets, and the station's
// low stock with its request to the store (magasin). The print sheet is also used by the cashier.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { getStore, onLive } from '../../lib/store';
import { useAppState, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { hm, plural } from '../../lib/format';
import { qtyText, readRecipe, type Pack, type Transfer } from '../../lib/stock';
import { tickets, type TLine } from '../../lib/tickets';
import { autoPrintOn, markPrinted, printTickets, setAutoPrint, type TicketCtx } from '../../lib/ticketPrint';
import type { Dest } from '../../lib/types';
import { Btn, Empty, Icon, Seg, Sheet, TextInput, cx } from '../../ui/ui';

// ---------- sold out ahead of time ----------
export function SoldOutSheet({ dest, onClose }: { dest: Dest; onClose: () => void }) {
  const st = useAppState(), refs = useRefs(), store = getStore(), me = store.me!;
  const [q, setQ] = useState('');
  const cats = refs.cats.filter(c => c.dest === dest);
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const items = refs.items.filter(i => cats.some(c => c.id === i.cat) && (!q.trim() || norm(i.name).includes(norm(q.trim()))));
  const outN = Object.values(st.menu || {}).filter(x => x && x.out && x.station === dest).length;
  const toggle = (id: string, name: string) => {
    const out = !!st.menu[id]?.out;
    store.update(d => {
      if (out) { delete d.menu[id]; return { kind: 'menu', text: name + ' remis en vente' }; }
      d.menu[id] = { out: true, at: Date.now(), by: me.short, station: dest, name };
      return { kind: 'menu', text: name + ' marqué épuisé ' + (dest === 'bar' ? 'au bar' : 'en cuisine') };
    });
    toast(out ? name + ' remis en vente sur les tablettes' : name + ' épuisé · retiré des tablettes et du menu QR');
  };
  return (
    <Sheet title={dest === 'bar' ? 'Boissons épuisées' : 'Plats épuisés'} sub="Touchez un article pour le retirer de la vente avant qu’il manque sur un bon. Il revient d’un toucher."
      onClose={onClose} width="wide" headExtra={<TextInput size="sm" value={q} onChange={e => setQ(e.target.value)} placeholder="Chercher" aria-label="Chercher un article" className="kds-so-search" />}
      foot={<><span className="grow faint">{outN ? plural(outN, 'article épuisé', 'articles épuisés') : 'Tout est en vente'}</span><Btn variant="primary" size="lg" onClick={onClose}>Terminé</Btn></>}>
      {!items.length && <Empty icon="restaurant_menu" title={q ? 'Aucun article' : 'Carte vide'}>{q ? 'Aucun article ne correspond.' : 'Le manager ajoute les plats et boissons dans le back-office, page Carte & prix.'}</Empty>}
      {cats.map(c => {
        const list = items.filter(i => i.cat === c.id);
        if (!list.length) return null;
        return (
          <div key={c.id} className="kds-so-cat">
            <h3>{c.name}</h3>
            <div className="kds-so-grid">
              {list.map(i => {
                const out = !!st.menu[i.id]?.out;
                return (
                  <button key={i.id} type="button" className={cx('kds-so-item', out && 'out')} onClick={() => toggle(i.id, i.name)} aria-pressed={out}>
                    <span className="grow kds-so-name">{i.name}</span>
                    <span className="kds-so-state"><Icon name={out ? 'block' : 'check_circle'} />{out ? 'Épuisé' : 'En vente'}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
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
