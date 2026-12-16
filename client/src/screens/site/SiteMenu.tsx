// The menu with delivery ordering: food / drinks switch, category cards, dish cards, the dish choice sheet, and the
// basket drawer (lines, then the delivery form, then the order's status). The cart rules are the QR menu's.
import { useEffect, useMemo, useState } from 'react';
import { hm } from '../../lib/format';
import { optKey } from '../../lib/soldout';
import { toast } from '../../lib/toast';
import { FitPhoto, Icon, cx } from '../../ui/ui';
import { ClosedNote, DeliveryForm, DeliveryStatus, type OnlineInfo } from '../qr/Delivery';
import { ItemSheet, type QItem } from '../qr/ItemSheet';
import { ORDER, SITE_MERGED_CATS } from './content';
import { F, Title, dishPhoto, telHref } from './bits';
import { hoursLine, lowestPrice, siteCats } from './siteRules';
import type { SiteData } from './Site';

export interface CartLine { key: string; id: string; name: string; qty: number; sel: Record<number, number[]>; detail: string; unit: number; note: string }

export function MenuSection({ data, failed, onRetry, cart, onAdd }: {
  data: SiteData | null; failed: boolean; onRetry: () => void; cart: CartLine[];
  onAdd: (it: QItem, qty: number, sel: Record<number, number[]>, note: string) => void;
}) {
  const [side, setSide] = useState<'cuisine' | 'bar'>('cuisine');
  const [cat, setCat] = useState('');
  const [item, setItem] = useState<QItem | null>(null);
  const cats = siteCats(data?.cats || [], SITE_MERGED_CATS).filter(c => c.dest === side);
  // the first category of the side, until the customer picks one (or when the picked one left the menu)
  useEffect(() => { if (!cats.some(c => c.id === cat)) setCat(cats[0]?.id || ''); }, [side, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const out = useMemo(() => new Set(data?.soldout || []), [data]);
  const soonAt = (id: string) => { const t = data?.soon?.[id]; return t && t > Date.now() ? t : 0; };
  const offText = (id: string) => (soonAt(id) ? 'Prêt à ' + hm(soonAt(id)) : 'Épuisé');
  const qtyOf = (id: string) => cart.filter(l => l.id === id).reduce((a, l) => a + l.qty, 0);
  const tap = (it: QItem) => {
    if (out.has(it.id)) return toast(soonAt(it.id) ? it.name + ' n’est pas encore prêt · disponible vers ' + hm(soonAt(it.id)) : it.name + ' est épuisé pour le moment', true);
    if (it.groups.length) return setItem(it);
    onAdd(it, 1, {}, '');
  };
  const dishesOf = (ids: string[]) => ids.flatMap(id => (data?.items || []).filter(i => i.cat === id));
  const items = dishesOf(cats.find(c => c.id === cat)?.ids || []);
  const sides = (['cuisine', 'bar'] as const).filter(s => (data?.cats || []).some(c => c.dest === s));

  return (
    <section id="carte" className="site-wrap site-section">
      <div className="site-col center">
        <Title kicker={ORDER.kicker} script="on vous livre" center>Commandez,</Title>
        <p className="site-muted narrow">{data ? 'Livraison à Lomé, ' + hoursLine(data.hours) + '. ' : ''}{ORDER.text}</p>
      </div>
      {data && !data.open && (
        <div className="site-closed"><ClosedNote info={{ open: data.open, reason: data.reason, hours: data.hours, phone: data.phone }} />{data.phone && <a href={telHref(data.phone)}>{data.phone}</a>}</div>
      )}
      {!data ? (
        <div className="site-col center">
          {failed ? <><p className="site-muted">Connexion impossible : la carte n’a pas pu être chargée.</p><button type="button" className="site-btn green" onClick={onRetry}>Réessayer</button></> : <div className="spinner" />}
        </div>
      ) : !data.cats.length ? <p className="site-muted center">La carte arrive bientôt.</p> : <>
        {sides.length > 1 && (
          <div className="site-sides">
            {sides.map(s => <button key={s} type="button" className={cx(side === s && 'on')} onClick={() => setSide(s)}>{s === 'cuisine' ? 'À manger' : 'À boire'}</button>)}
          </div>
        )}
        <div className="site-cats">
          {cats.map(c => {
            const its = dishesOf(c.ids), pic = its.find(i => i.photo), on = c.id === cat;
            return (
              <button key={c.id} type="button" className={cx('site-cat', on && 'on')} onClick={() => setCat(c.id)}>
                <span className="site-photo round lg">{pic?.photo ? <FitPhoto src={dishPhoto(pic.id, pic.photo)} lazy /> : <Icon name={c.dest === 'bar' ? 'local_bar' : 'restaurant'} />}<span className="count">{its.length}</span></span>
                <span className="name">{c.name}</span>
              </button>
            );
          })}
        </div>
        <div className="site-dishes">
          {items.map(it => {
            const q = qtyOf(it.id), so = out.has(it.id), from = it.groups.some(g => g.variant);
            const sub = it.desc || (it.groups.length ? (it.groups.map(g => g.label).join(', ') + ' au choix').replace(/^./, ch => ch.toUpperCase()) : '');
            return (
              <article key={it.id} className={cx('site-dish', so && 'out')}>
                <button type="button" className="site-dish-pic" onClick={() => tap(it)} aria-label={it.name}>
                  {it.photo ? <FitPhoto src={dishPhoto(it.id, it.photo)} lazy /> : <Icon name={data.cats.find(c => c.id === it.cat)?.dest === 'bar' ? 'local_bar' : 'restaurant'} />}
                </button>
                <div className="site-dish-body">
                  <h3>{it.name}</h3>
                  <p>{sub}</p>
                  <div className="site-dish-foot">
                    <span className="price">{(from ? 'dès ' : '') + F(lowestPrice(it))}</span>
                    {so ? <span className="site-off">{offText(it.id)}</span>
                      : <button type="button" className={cx('site-add', q > 0 && 'in')} onClick={() => tap(it)}>{q > 0 ? q + ' au panier · +' : it.groups.length ? 'Choisir' : '+ Ajouter'}</button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </>}
      {item && <div className="qr-page site-sheet"><ItemSheet it={item} off={(name: string) => (out.has(optKey(name)) ? offText(optKey(name)) : '')} onClose={() => setItem(null)} onAdd={(qty, sel, note) => { onAdd(item, qty, sel, note); setItem(null); }} /></div>}
    </section>
  );
}

/** the basket on the side (bottom sheet on a phone): lines and the delivery form, or the orders' status */
export function CartDrawer({ mode, cart, total, info, phone, onBump, onSent, onRefresh, onMenu, onClose }: {
  mode: 'cart' | 'status'; cart: CartLine[]; total: number; info: OnlineInfo | null; phone: string;
  onBump: (key: string, d: number) => void; onSent: () => void; onRefresh: () => void; onMenu: () => void; onClose: () => void;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', esc); };
  }, [onClose]);
  return (
    <div className="site-drawer-bg" onClick={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="site-drawer qr-page" role="dialog" aria-label={mode === 'status' ? 'Suivi de commande' : 'Ma commande'}>
        <header className="site-drawer-head">
          <div><h2>{mode === 'status' ? 'Suivi de commande' : 'Ma commande'}</h2><small>Livraison · paiement en espèces à la livraison</small></div>
          <button type="button" className="site-x" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
        </header>
        <div className="site-drawer-body">
          {mode === 'status' ? <>
            <DeliveryStatus phone={phone} onMenu={onMenu} />
            {phone && <p className="site-muted center">Une question ? <a href={telHref(phone)}>{phone}</a></p>}
            <button type="button" className="site-btn ghost" onClick={onMenu}>Nouvelle commande</button>
          </> : !cart.length ? (
            <div className="site-col center"><p className="site-muted">Votre panier est vide.</p><button type="button" className="site-btn green" onClick={onMenu}>Voir la carte</button></div>
          ) : <>
            <div className="qr-card">
              {cart.map(l => (
                <div key={l.key} className="qr-cline">
                  <span className="grow"><b>{l.name}</b>{l.detail && <small>{l.detail}</small>}{l.note && <small className="qr-n">« {l.note} »</small>}<span className="tnum qr-price">{l.qty} × {F(l.unit)}</span></span>
                  <span className="qr-step">
                    <button type="button" onClick={() => onBump(l.key, -1)} aria-label="Un de moins"><Icon name="remove" /></button>
                    <b className="tnum">{l.qty}</b>
                    <button type="button" onClick={() => onBump(l.key, 1)} aria-label="Un de plus"><Icon name="add" /></button>
                  </span>
                </div>
              ))}
              <button type="button" className="qr-more" onClick={onMenu}><Icon name="add" />Ajouter autre chose</button>
            </div>
            <DeliveryForm lines={cart.map(l => ({ id: l.id, qty: l.qty, sel: l.sel, note: l.note }))} total={total} info={info} onSent={onSent} onRefresh={onRefresh} />
          </>}
        </div>
      </aside>
    </div>
  );
}
