// Menu QR: the light page a customer opens by scanning the code on the table. No app, no account.
// The same page, in mode « delivery », is the main address: the customer orders for delivery, pays the rider in
// cash, and the cashier calls to confirm (form and status in Delivery.tsx).
// Accueil → La carte (every dish, then every drink, on one long page) → Panier → Suivi. A waiter confirms each order before it goes to the kitchen and the bar.
// The customer can also call a waiter or ask for the bill; payment stays cash, with the waiter.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api';
import { fmt, hm } from '../../lib/format';
import { unitFor } from '../../lib/money';
import { optKey } from '../../lib/soldout';
import { toast } from '../../lib/toast';
import type { Item } from '../../lib/types';
import { Icon, Sheet, Toaster, cx } from '../../ui/ui';
import { ClosedNote, DeliveryForm, DeliveryStatus, PhoneLink, loadSaved, type OnlineInfo } from './Delivery';
import './qr.css';

type QItem = Item & { photo?: string };
interface Menu { table: string; zone: string; name: string; cats: { id: string; name: string; dest: 'cuisine' | 'bar' }[]; items: QItem[]; soldout: string[]; soon?: Record<string, number>; waiter: string | null }
interface CartLine { key: string; id: string; name: string; qty: number; sel: Record<number, number[]>; detail: string; unit: number; note: string }
interface Sent { id: string; at: number; name: string; lines: { id: string; name: string; qty: number; detail: string; unit: number; note: string }[] }
interface LineState { status: string; unavail: boolean }
interface OrderState { id: string; status: 'new' | 'confirmed' | 'refused' | 'gone' | string; by: string | null; skip: number[]; lines: (LineState | null)[] }

const F = (n: number) => fmt(n) + ' F';
const params = () => { const q = new URLSearchParams(location.search); return { t: q.get('t') || '', k: q.get('k') || '' }; };
const qs = (p: { t: string; k: string }) => 't=' + encodeURIComponent(p.t) + '&k=' + encodeURIComponent(p.k);

// the customer's own orders stay on the phone for the evening
const KEEP = 6 * 3600000;
const sentKey = (t: string) => 'av-qr-' + t;
function loadSent(t: string): Sent[] {
  try { const v = JSON.parse(localStorage.getItem(sentKey(t)) || '[]'); return Array.isArray(v) ? v.filter((o: Sent) => o && o.id && Date.now() - o.at < KEEP) : []; } catch { return []; }
}
function saveSent(t: string, list: Sent[]): void { try { localStorage.setItem(sentKey(t), JSON.stringify(list)); } catch { /* private mode */ } }

export default function QrMenu({ mode = 'table' }: { mode?: 'table' | 'delivery' }) {
  const del = mode === 'delivery';
  const p = useMemo(params, []);
  const [info, setInfo] = useState<OnlineInfo | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [err, setErr] = useState('');
  const [screen, setScreen] = useState<'home' | 'menu' | 'cart' | 'status'>('home');
  const [cat, setCat] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [item, setItem] = useState<QItem | null>(null);
  const [name, setName] = useState(() => { try { return localStorage.getItem('av-qr-name') || ''; } catch { return ''; } });
  const [sent, setSent] = useState<Sent[]>(() => (del ? [] : loadSent(p.t)));
  const [states, setStates] = useState<Record<string, OrderState>>({});
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await api('GET', del ? '/api/online/menu' : '/api/qr/menu?' + qs(p));
    if (r.status === 200 && r.data && del) {
      const { open, reason, hours, phone, ...m } = r.data;
      setMenu({ ...m, table: '', zone: '', waiter: null }); setInfo({ open, reason, hours, phone: phone || '' }); setErr(''); return;
    }
    if (r.status === 200 && r.data) { setMenu(r.data); setErr(''); return; }
    if (r.status === 404 || r.status === 400) setErr((r.data && r.data.error) || 'Ce QR code n’est pas valide. Demandez à votre serveur.');
    else if (!menu) setErr('Connexion impossible. Vérifiez le réseau, puis réessayez.');
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.title = (del ? 'Livraison' : 'Menu') + ' · Au Village';
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => { if (menu) document.title = (del ? 'Livraison · ' : 'Menu · ') + menu.name; }, [menu, del]);

  // the steps of the customer's orders, until they are all on their way
  const ids = sent.map(o => o.id).join(',');
  const poll = useCallback(async () => {
    if (!ids) return;
    const r = await api('GET', '/api/qr/status?' + qs(p) + '&ids=' + ids);
    if (r.status !== 200 || !r.data) return;
    const next: Record<string, OrderState> = {};
    for (const o of r.data.orders || []) next[o.id] = o;
    setStates(next);
    if (menu && r.data.waiter !== menu.waiter) setMenu({ ...menu, waiter: r.data.waiter });
  }, [ids, p, menu]);
  const done = sent.every(o => { const s = states[o.id]; return s && (stepOf(s) >= 3 || s.status === 'refused' || s.status === 'gone'); });
  useEffect(() => {
    if (!ids) return;
    void poll();
    if (done) return;
    const t = setInterval(() => { if (document.visibilityState === 'visible') void poll(); }, 8000);
    return () => clearInterval(t);
  }, [ids, done]); // eslint-disable-line react-hooks/exhaustive-deps

  const out = useMemo(() => new Set(menu?.soldout || []), [menu]);
  // « pas encore prêt »: the time it is back on sale, or nothing when it is simply sold out
  const soonAt = (id: string) => { const t = menu?.soon?.[id]; return t && t > Date.now() ? t : 0; };
  const offText = (id: string) => (soonAt(id) ? 'Prêt à ' + hm(soonAt(id)) : 'Épuisé');
  // the whole menu on one page: the dishes first, then the drinks, one section per category
  const parts = useMemo(() => {
    const cats = menu?.cats || [];
    return ([['cuisine', 'Les plats', 'restaurant'], ['bar', 'Les boissons', 'local_bar']] as const)
      .map(([dest, title, icon]) => ({ dest, title, icon, cats: cats.filter(c => c.dest === dest) }))
      .filter(x => x.cats.length);
  }, [menu]);
  const order = useMemo(() => parts.flatMap(x => x.cats), [parts]);

  // while the customer scrolls, the category they are reading lights up in the bar at the top
  useEffect(() => {
    if (screen !== 'menu' || !order.length) return;
    const onScroll = () => {
      const top = document.querySelector('.qr-cats')?.getBoundingClientRect().bottom ?? 130;
      const end = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let on = order[0].id;
      for (const c of order) { const el = document.getElementById('qr-sec-' + c.id); if (el && el.getBoundingClientRect().top <= top + 12) on = c.id; }
      setCat(end ? order[order.length - 1].id : on);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [screen, order]);
  // keep the lit category visible in the bar when there are many
  useEffect(() => {
    const nav = document.querySelector('.qr-cats') as HTMLElement | null, chip = document.getElementById('qr-chip-' + cat);
    if (nav && chip) nav.scrollTo({ left: chip.offsetLeft - 14, behavior: 'smooth' });
  }, [cat]);
  const jump = (id: string) => document.getElementById('qr-sec-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const count = cart.reduce((a, l) => a + l.qty, 0), total = cart.reduce((a, l) => a + l.qty * l.unit, 0);

  const addToCart = (it: QItem, qty: number, sel: Record<number, number[]>, note: string) => {
    const r = unitFor(it, sel), key = it.id + '|' + JSON.stringify(sel) + '|' + note;
    setCart(c => c.some(l => l.key === key) ? c.map(l => l.key === key ? { ...l, qty: l.qty + qty } : l) : c.concat({ key, id: it.id, name: it.name, qty, sel, detail: r.detail, unit: r.unit, note }));
    toast(it.name + ' ajouté au panier');
  };
  const tap = (it: QItem) => {
    if (out.has(it.id)) return toast(soonAt(it.id) ? it.name + ' n’est pas encore prêt · disponible vers ' + hm(soonAt(it.id)) : it.name + ' est épuisé pour ce soir', true);
    if (it.groups.length) return setItem(it);
    addToCart(it, 1, {}, '');
  };
  const bump = (key: string, d: number) => setCart(c => c.map(l => l.key === key ? { ...l, qty: l.qty + d } : l).filter(l => l.qty > 0));

  const send = async () => {
    if (!cart.length || busy) return;
    setBusy(true);
    try { localStorage.setItem('av-qr-name', name.trim()); } catch { /* private mode */ }
    const r = await api('POST', '/api/qr/order', { ...p, name: name.trim(), lines: cart.map(l => ({ id: l.id, qty: l.qty, sel: l.sel, note: l.note })) });
    setBusy(false);
    if (r.status !== 200 || !r.data) {
      toast((r.data && r.data.error) || 'Commande non envoyée : vérifiez le réseau et réessayez', true);
      if (r.status === 400) void load();
      return;
    }
    const o: Sent = { id: r.data.id, at: r.data.at || Date.now(), name: name.trim(), lines: r.data.lines };
    const list = [o].concat(sent);
    setSent(list); saveSent(p.t, list); setCart([]); setScreen('status');
    window.scrollTo(0, 0);
  };
  const ping = async (kind: 'call' | 'bill') => {
    const r = await api('POST', '/api/qr/ping', { ...p, kind });
    if (r.status !== 200) return toast((r.data && r.data.error) || 'Demande non envoyée : vérifiez le réseau', true);
    toast(kind === 'bill' ? 'Votre serveur arrive avec l’addition' : 'Un serveur arrive à votre table');
  };

  if (err && !menu) return (
    <div className="qr-page"><div className="qr-error">
      <img className="qr-mark big logo" src="/logo.jpg" alt="Au Village" />
      <h1>{del ? 'Commande en ligne indisponible' : 'Menu indisponible'}</h1>
      <p>{err}</p>
      <button type="button" className="qr-btn dark" onClick={() => void load()}><Icon name="refresh" />Réessayer</button>
    </div><Toaster /></div>
  );
  if (!menu) return <div className="qr-page"><div className="loading"><div className="spinner" /></div></div>;

  const tableLine = 'Table ' + menu.table + (menu.zone ? ' · ' + menu.zone : '');
  const pill = del ? 'Livraison' : 'Table ' + menu.table;
  const hasSaved = del && loadSaved().length > 0;
  const go = (s: typeof screen) => { setScreen(s); window.scrollTo(0, 0); };
  const drinks = parts.find(x => x.dest === 'bar')?.cats[0]?.id;

  return (
    <div className="qr-page">
      {screen === 'home' && del && (
        <div className="qr-home">
          <div className="qr-hero">
            <div className="qr-brand"><img className="qr-mark logo" src="/logo.jpg" alt="Au Village" /><span>{menu.name}</span></div>
            <span className="qr-table"><Icon name="delivery_dining" size={18} />Livraison · paiement en espèces à la livraison</span>
            <h1>Bienvenue !</h1>
            <p>Choisissez vos plats, envoyez la commande : nous vous appelons pour la confirmer, puis nous livrons.</p>
            {info && <PhoneLink phone={info.phone} />}
          </div>
          <div className="qr-home-actions">
            {info && !info.open && <ClosedNote info={info} />}
            <button type="button" className="qr-btn dark big" onClick={() => go('menu')}><Icon name="restaurant_menu" />{info && !info.open ? 'Voir la carte' : 'Voir la carte et commander'}</button>
            {drinks && <button type="button" className="qr-btn big" onClick={() => { go('menu'); setTimeout(() => document.getElementById('qr-sec-' + drinks)?.scrollIntoView({ block: 'start' }), 0); }}><Icon name="local_bar" />Voir les boissons</button>}
            {hasSaved && <button type="button" className="qr-btn big" onClick={() => go('status')}><Icon name="receipt" />Suivre ma commande</button>}
            <p className="qr-cash"><Icon name="payments" size={18} />Paiement en espèces au livreur.</p>
          </div>
        </div>
      )}

      {screen === 'home' && !del && (
        <div className="qr-home">
          <div className="qr-hero">
            <div className="qr-brand"><img className="qr-mark logo" src="/logo.jpg" alt="Au Village" /><span>{menu.name}</span></div>
            <span className="qr-table"><Icon name="table_restaurant" size={18} />{tableLine}</span>
            <h1>Bienvenue !</h1>
            <p>Consultez la carte et commandez depuis votre téléphone.</p>
          </div>
          <div className="qr-home-actions">
            <button type="button" className="qr-btn dark big" onClick={() => go('menu')}><Icon name="restaurant_menu" />Voir la carte et commander</button>
            {drinks && <button type="button" className="qr-btn big" onClick={() => { go('menu'); setTimeout(() => document.getElementById('qr-sec-' + drinks)?.scrollIntoView({ block: 'start' }), 0); }}><Icon name="local_bar" />Voir les boissons</button>}
            {sent.length > 0 && <button type="button" className="qr-btn big" onClick={() => go('status')}><Icon name="receipt" />Suivre ma commande</button>}
            <div className="qr-two">
              <button type="button" className="qr-btn" onClick={() => void ping('call')}><Icon name="front_hand" />Appeler un serveur</button>
              <button type="button" className="qr-btn" onClick={() => void ping('bill')}><Icon name="receipt_long" />L’addition</button>
            </div>
            <p className="qr-cash"><Icon name="payments" size={18} />Paiement en espèces auprès de votre serveur.</p>
          </div>
        </div>
      )}

      {screen === 'menu' && (
        <div className="qr-menu">
          <header className="qr-bar">
            <button type="button" className="qr-back" onClick={() => go('home')} aria-label="Retour"><Icon name="arrow_back" /></button>
            <b className="grow">La carte</b><span className="qr-pill">{pill}</span>
          </header>
          {order.length > 0 && (
            <nav className="qr-cats" aria-label="Catégories">
              {parts.map((x, pi) => [
                pi > 0 && <span key={'sep-' + x.dest} className="qr-cats-sep" aria-hidden="true" />,
                ...x.cats.map(c => <button key={c.id} id={'qr-chip-' + c.id} type="button" className={cx('qr-cat', x.dest, cat === c.id && 'on')} onClick={() => jump(c.id)}>{c.name}</button>),
              ])}
            </nav>
          )}
          {!order.length && <p className="qr-empty">{del ? 'La carte arrive bientôt.' : 'La carte arrive bientôt. Demandez à votre serveur.'}</p>}
          {parts.map(x => (
            <div key={x.dest} className={cx('qr-part', x.dest)}>
              <h2 className="qr-part-head"><Icon name={x.icon} />{x.title}</h2>
              {x.cats.map(c => (
                <section key={c.id} id={'qr-sec-' + c.id} className="qr-list">
                  <h3 className="qr-list-head">{c.name}</h3>
                  {menu.items.filter(i => i.cat === c.id).map(it => {
                    const q = cart.filter(l => l.id === it.id).reduce((a, l) => a + l.qty, 0), so = out.has(it.id);
                    return (
                      <button key={it.id} type="button" className={cx('qr-item', so && 'out')} onClick={() => tap(it)}>
                        {it.photo ? <img className="qr-ph" src={'/api/qr/photo/' + encodeURIComponent(it.id) + '?v=' + it.photo} alt="" loading="lazy" /> : <span className={cx('qr-ph none', x.dest)}><Icon name={x.icon} /></span>}
                        <span className="grow qr-item-text">
                          <b>{it.name}</b>
                          {it.groups.length > 0 && <small>{(it.groups.map(g => g.label).join(', ') + ' au choix').replace(/^./, ch => ch.toUpperCase())}</small>}
                          <span className="tnum qr-price">{(it.groups.some(g => g.variant) ? 'dès ' : '') + F(it.price)}</span>
                        </span>
                        <span className={cx('qr-add', so ? 'out' : q ? 'on' : '')}>{so ? offText(it.id) : q ? q : <Icon name="add" />}</span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
          ))}
          {count > 0 && !item && (
            <button type="button" className="qr-cartbar" onClick={() => go('cart')}>
              <span className="qr-cartbar-n tnum">{count}</span><b className="grow">Voir le panier</b><b className="tnum">{F(total)}</b>
            </button>
          )}
        </div>
      )}

      {screen === 'cart' && (
        <div className="qr-cart">
          <header className="qr-bar">
            <button type="button" className="qr-back" onClick={() => go('menu')} aria-label="Retour"><Icon name="arrow_back" /></button>
            <b className="grow">Votre panier</b><span className="qr-pill">{pill}</span>
          </header>
          {!cart.length ? (
            <div className="qr-empty"><p>Votre panier est vide.</p><button type="button" className="qr-btn dark" onClick={() => go('menu')}>Voir la carte</button></div>
          ) : (
            <>
              <div className="qr-card">
                {cart.map(l => (
                  <div key={l.key} className="qr-cline">
                    <span className="grow"><b>{l.name}</b>{l.detail && <small>{l.detail}</small>}{l.note && <small className="qr-n">« {l.note} »</small>}<span className="tnum qr-price">{F(l.qty * l.unit)}</span></span>
                    <span className="qr-step">
                      <button type="button" onClick={() => bump(l.key, -1)} aria-label="Un de moins"><Icon name="remove" /></button>
                      <b className="tnum">{l.qty}</b>
                      <button type="button" onClick={() => bump(l.key, 1)} aria-label="Un de plus"><Icon name="add" /></button>
                    </span>
                  </div>
                ))}
                <button type="button" className="qr-more" onClick={() => go('menu')}><Icon name="add" />Ajouter autre chose</button>
              </div>
              {del ? (
                <DeliveryForm lines={cart.map(l => ({ id: l.id, qty: l.qty, sel: l.sel, note: l.note }))} total={total} info={info}
                  onSent={() => { setCart([]); go('status'); }} onRefresh={() => void load()} />
              ) : <>
              <label className="qr-field">Votre prénom (facultatif)
                <input className="input" value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="Prénom" autoComplete="given-name" />
              </label>
              <p className="qr-confirm"><Icon name="verified_user" size={18} />{menu.waiter ? 'Votre serveur (' + menu.waiter + ') confirme la commande avant qu’elle parte en cuisine et au bar.' : 'Un serveur confirme la commande avant qu’elle parte en cuisine et au bar.'}</p>
              <div className="qr-sendbar">
                <span className="grow"><small className="faint">Total</small><b className="tnum">{F(total)}</b></span>
                <button type="button" className="qr-btn dark" onClick={() => void send()} disabled={busy}><Icon name="send" />{busy ? 'Envoi…' : 'Envoyer la commande'}</button>
              </div>
              </>}
            </>
          )}
        </div>
      )}

      {screen === 'status' && del && (
        <div className="qr-status">
          <header className="qr-bar">
            <button type="button" className="qr-back" onClick={() => go('home')} aria-label="Retour"><Icon name="arrow_back" /></button>
            <b className="grow">Ma commande</b><span className="qr-pill">{pill}</span>
          </header>
          <DeliveryStatus phone={info?.phone || ''} onMenu={() => go('menu')} />
          <div className="qr-status-actions">
            <p className="qr-cash"><Icon name="payments" size={18} />Paiement en espèces au livreur.</p>
            <button type="button" className="qr-btn" onClick={() => go('menu')}><Icon name="add" />Commander autre chose</button>
          </div>
        </div>
      )}

      {screen === 'status' && !del && (
        <div className="qr-status">
          <header className="qr-bar">
            <button type="button" className="qr-back" onClick={() => go('home')} aria-label="Retour"><Icon name="arrow_back" /></button>
            <b className="grow">Ma commande</b><span className="qr-pill">Table {menu.table}</span>
          </header>
          {!sent.length && <div className="qr-empty"><p>Aucune commande en cours.</p><button type="button" className="qr-btn dark" onClick={() => go('menu')}>Voir la carte</button></div>}
          {sent.map(o => <SentCard key={o.id} o={o} s={states[o.id]} table={menu.table} waiter={menu.waiter} />)}
          {sent.length > 0 && (
            <div className="qr-status-actions">
              <p className="qr-cash"><Icon name="payments" size={18} />Le paiement se fait en espèces auprès de votre serveur.</p>
              <button type="button" className="qr-btn" onClick={() => go('menu')}><Icon name="add" />Commander autre chose</button>
              <button type="button" className="qr-btn dark" onClick={() => void ping('bill')}><Icon name="receipt_long" />Demander l’addition</button>
            </div>
          )}
        </div>
      )}

      {item && <ItemSheet it={item} off={(name: string) => (out.has(optKey(name)) ? offText(optKey(name)) : '')} onClose={() => setItem(null)} onAdd={(qty, sel, note) => { addToCart(item, qty, sel, note); setItem(null); }} />}
      <Toaster />
    </div>
  );
}

/** 0 envoyée · 1 confirmée · 2 en préparation · 3 prête */
function stepOf(s: OrderState | undefined): number {
  if (!s) return 0;
  let st = s.status === 'confirmed' ? 1 : 0;
  const ls = s.lines.filter((l): l is LineState => !!l && l.status !== 'cancelled');
  if (ls.some(l => ['prep', 'ready', 'served'].includes(l.status))) st = Math.max(st, 2);
  if (ls.length && ls.every(l => ['ready', 'served'].includes(l.status))) st = 3;
  return st;
}

function SentCard({ o, s, table, waiter }: { o: Sent; s: OrderState | undefined; table: string; waiter: string | null }) {
  const step = stepOf(s), refused = s?.status === 'refused';
  const labels = ['Commande envoyée', 'Confirmée par ' + (s?.by || waiter || 'votre serveur'), 'En préparation', 'Prête · votre serveur l’apporte'];
  const noteOf = (i: number) => {
    if (refused) return 'Votre serveur passe vous voir';
    if (s?.skip?.includes(i)) return 'Retiré par votre serveur';
    const l = s?.lines[i];
    return l && l.status === 'cancelled' ? (l.unavail ? 'Indisponible · votre serveur passe vous voir' : 'Annulé') : '';
  };
  const sum = o.lines.reduce((a, l, i) => a + (noteOf(i) ? 0 : l.qty * l.unit), 0);
  return (
    <div className="qr-card qr-sent">
      <div className="qr-sent-head">
        <h2>{refused ? 'Votre serveur passe vous voir' : step >= 3 ? 'Votre commande arrive' : 'Merci' + (o.name ? ' ' + o.name : '') + ' !'}</h2>
        <span className="faint">Table {table} · envoyée à {hm(o.at)}</span>
      </div>
      {!refused && (
        <ol className="qr-steps">
          {labels.map((t, i) => (
            <li key={i} className={cx(i < step && 'done', i === step && 'cur')}>
              <span className="qr-sdot">{i < step ? <Icon name="check" size={16} /> : i === step ? <Icon name="more_horiz" size={16} /> : null}</span>{t}
            </li>
          ))}
        </ol>
      )}
      <div className="qr-sent-lines">
        {o.lines.map((l, i) => {
          const n = noteOf(i);
          return (
            <div key={i} className={cx('qr-sline', n && 'off')}>
              <span className="grow"><b>{l.qty} × {l.name}</b>{l.detail && <small>{l.detail}</small>}{n && <small className="qr-warn">{n}</small>}</span>
              <span className="tnum">{n ? '—' : F(l.qty * l.unit)}</span>
            </div>
          );
        })}
        <div className="qr-sline total"><b className="grow">Total</b><b className="tnum">{F(sum)}</b></div>
      </div>
    </div>
  );
}

/** `off`: « Épuisé » or « Prêt à 19:45 » for a supplement the kitchen took off sale, else empty */
function ItemSheet({ it, off, onClose, onAdd }: { it: QItem; off: (name: string) => string; onClose: () => void; onAdd: (qty: number, sel: Record<number, number[]>, note: string) => void }) {
  const [sel, setSel] = useState<Record<number, number[]>>({});
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const offC = (gi: number, ci: number) => (it.groups[gi].variant ? '' : off(it.groups[gi].choices[ci][0]));
  const pick = (gi: number, ci: number) => {
    const g = it.groups[gi], cur = sel[gi] || [];
    if (offC(gi, ci)) return;
    setSel({ ...sel, [gi]: g.multi ? (cur.includes(ci) ? cur.filter(x => x !== ci) : cur.concat(ci)) : (cur.includes(ci) && !g.req ? [] : [ci]) });
  };
  const missing = it.groups.filter((g, gi) => g.req && !(sel[gi] || []).length).map(g => g.label.toLowerCase());
  const r = unitFor(it, sel);
  return (
    <Sheet title={it.name} sub={(it.groups.some(g => g.variant) ? 'dès ' : '') + F(it.price)} onClose={onClose} className="qr-sheet"
      foot={<>
        <span className="qr-step">
          <button type="button" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Un de moins"><Icon name="remove" /></button>
          <b className="tnum">{qty}</b>
          <button type="button" onClick={() => setQty(qty + 1)} aria-label="Un de plus"><Icon name="add" /></button>
        </span>
        <button type="button" className="qr-btn dark grow" disabled={missing.length > 0} onClick={() => onAdd(qty, sel, note.trim())}>
          {missing.length ? 'Choisir : ' + missing.join(', ') : 'Ajouter · ' + F(r.unit * qty)}
        </button>
      </>}>
      {it.photo && <img className="qr-sheet-ph" src={'/api/qr/photo/' + encodeURIComponent(it.id) + '?v=' + it.photo} alt="" />}
      {it.groups.map((g, gi) => {
        const picked = sel[gi] || [];
        return (
          <div key={gi} className="qr-group">
            <div className="qr-group-head"><b>{g.label}</b><span className={cx(g.req && !picked.length ? 'req' : 'faint')}>{g.multi ? 'Plusieurs choix' : g.req ? 'Obligatoire' : 'Facultatif'}</span></div>
            <div className="qr-chips">
              {g.choices.map((c, ci) => (
                <button key={ci} type="button" className={cx('qr-chip', picked.includes(ci) && 'on', offC(gi, ci) && 'off')} disabled={!!offC(gi, ci)} onClick={() => pick(gi, ci)}>
                  {c[0]}{offC(gi, ci) ? <small>{offC(gi, ci)}</small> : (g.variant || c[1] > 0) && <small>{g.variant ? F(c[1]) : '+' + fmt(c[1])}</small>}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <label className="qr-field">Une précision ?
        <input className="input" value={note} maxLength={140} onChange={e => setNote(e.target.value)} placeholder="Ex. : bien cuit, sans piment" />
      </label>
    </Sheet>
  );
}
