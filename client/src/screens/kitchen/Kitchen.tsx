// Kitchen and bar display: the same screen for both, each showing only its own items.
// A ticket is one round sent by a waiter. Nouveaux → Accepter → En préparation → Prêt → Prêts (until served).
// While a ticket is in preparation, each dish is ticked ready on its own: its waiter is told and its timer stops.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { chime, wakeAudio } from '../../lib/chime';
import { getStore, logout } from '../../lib/store';
import { actorOf } from '../../lib/orderOps';
import { useAppState, useNow, useRefs } from '../../lib/hooks';
import { toast } from '../../lib/toast';
import { hm, money, plural } from '../../lib/format';
import type { Refs } from '../../lib/refs';
import type { Alert, Dest } from '../../lib/types';
import { isExpired, isOut, optKey, outLabel, stockMsg } from '../../lib/soldout';
import { levelOf, worstOf } from '../../lib/times';
import { autoPrintOn, markPrinted, printTickets, useAutoPrint } from '../../lib/ticketPrint';
import { PhoneOrder } from './PhoneOrder';
import { LowStockBar, PrintSheet, SoldOutSheet, StockNote, useLineStock, useStationStock, useTicketCtx } from './Tools';
import { Avatar, Clock, Empty, Icon, cx } from '../../ui/ui';
import './kitchen.css';

import { kindOf, tickets, type Status, type Ticket, type TLine } from '../../lib/tickets';
export { tickets };

const label = (t: Ticket) => (t.take ? 'Commande ' : 'Table ') + t.tid;
// under an hour: 07:42; from an hour on: 1 h 49 (a 109:18 is hard to read across a kitchen)
const mmss = (secs: number) => secs >= 3600
  ? Math.floor(secs / 3600) + ' h ' + String(Math.floor(secs / 60) % 60).padStart(2, '0')
  : String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0');

/** `embedded`: shown inside the till (its « Bar » view). The till has its own header, sign-out and backup printing,
 *  so this keeps only the ticket tools. It stays mounted while hidden, so a new ticket still rings. */
export default function Kitchen({ station = 'cuisine', embedded = false }: { station?: string; embedded?: boolean }) {
  const dest: Dest = station === 'bar' ? 'bar' : 'cuisine';
  const cu = dest === 'cuisine';
  const st = useAppState();
  const refs = useRefs();
  const now = useNow(1000);
  const store = getStore();
  const me = store.me!;
  const [unav, setUnav] = useState<Record<string, boolean>>({});
  const [sound, setSound] = useState(() => localStorage.getItem('av-kds-sound') !== 'off');
  const [tab, setTab] = useState<Status>('new');
  const [flash, setFlash] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState<'soldout' | 'print' | null>(null);
  const [phone, setPhone] = useState(false);
  const closePhone = useCallback(() => setPhone(false), []);
  const [printOn, setPrintOn] = useState(() => autoPrintOn(dest, 'kds'));
  const stock = useStationStock(cu ? 'cui' : 'bar');
  const lineStock = useLineStock(stock.data);
  const ticketCtx = useTicketCtx();
  // bons imprimés: each new ticket comes out on this screen's printer while it is turned on
  useAutoPrint(st, [dest], s => s === dest && printOn && !embedded, ticketCtx);

  const all = useMemo(() => tickets(st, dest), [st, dest]);
  const by = (k: Status) => all.filter(t => t.status === k).sort((a, b) => a.sentAt - b.sentAt);
  const nw = by('new'), pr = by('prep'), rd = by('ready');

  // new tickets: chime and outline them for a few seconds
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = nw.map(t => t.id);
    if (seen.current) {
      const fresh = ids.filter(id => !seen.current!.has(id));
      if (fresh.length) {
        if (sound) chime();
        setFlash(f => { const n = { ...f }; fresh.forEach(id => { n[id] = true; }); return n; });
        setTimeout(() => setFlash(f => { const n = { ...f }; fresh.forEach(id => { delete n[id]; }); return n; }), 6000);
      }
    }
    seen.current = new Set(ids);
  }, [nw.map(t => t.id).join(','), sound]); // eslint-disable-line react-hooks/exhaustive-deps

  // a whole order cancelled while this station was on it: its ticket is gone, so a red band says to stop, until it is tapped
  const [voids, setVoids] = useState<Alert[]>([]);
  const seenVoid = useRef<Set<string> | null>(null);
  const voided = (st.inbox || []).filter(x => x.kind === 'void');
  useEffect(() => {
    const fresh = seenVoid.current ? voided.filter(x => !seenVoid.current!.has(x.id) && x.by !== me.short && x.lines.some(l => l.dest === dest && l.todo)) : [];
    if (fresh.length) { setVoids(v => v.concat(fresh).slice(-5)); if (sound) chime(); }
    seenVoid.current = new Set(voided.map(x => x.id));
  }, [voided.map(x => x.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  // browsers only allow sound after a touch on the page
  useEffect(() => {
    const wake = () => { if (sound) wakeAudio(); };
    window.addEventListener('pointerdown', wake);
    return () => window.removeEventListener('pointerdown', wake);
  }, [sound]);
  useEffect(() => { if (!embedded) document.title = (nw.length ? '(' + nw.length + ') ' : '') + (cu ? 'Cuisine' : 'Bar') + ' · Au Village'; }, [nw.length, cu, embedded]);

  const toggleSound = () => {
    const on = !sound;
    setSound(on);
    try { localStorage.setItem('av-kds-sound', on ? 'on' : 'off'); } catch { /* private mode */ }
    if (on) { wakeAudio(); setTimeout(chime, 60); }
  };

  const waiterOf = (t: Ticket) => (t.w ? refs.person(t.w)?.short || '' : '');
  // a phone order taken on this screen has no waiter: the cook hands it to the till
  const own = (t: Ticket) => t.w === me.id;
  const warned = (t: Ticket) => (own(t) ? 'à remettre à la caisse' : t.w ? (waiterOf(t) || 'Le serveur') + ' est prévenu' : 'le serveur est prévenu');
  const where = cu ? 'en cuisine' : 'au bar';

  // one dish ticked ready: saved at once, so its waiter gets the banner, the sound and the phone notification
  const tick = (t: Ticket, uid: string) => {
    const at = Date.now(), lab = label(t), tl = t.lines.find(l => l.uid === uid);
    if (!tl || tl.ready || tl.cancelled || tl.req) return;
    store.update(d => {
      const o = d.orders[t.tid], l = o?.lines.find(x => x.uid === uid);
      if (!o || !l || l.status !== 'prep') return;
      l.status = 'ready'; l.readyAt = at;
      o.ready = true;
      return { kind: 'kds', tid: t.tid, text: l.qty + ' × ' + l.name + ' prêt ' + where + ' · ' + lab };
    });
    toast(tl.qty + ' × ' + tl.name + ' prêt · ' + warned(t));
  };

  const act = (t: Ticket) => {
    const now = Date.now(), lab = label(t), uids = t.lines.map(l => l.uid);
    if (t.status === 'new') {
      const off = t.lines.filter(l => !l.cancelled && l.sent && unav[l.uid]), offIds = off.map(l => l.uid);
      const okN = t.lines.filter(l => !l.cancelled && !unav[l.uid]).length;
      store.update(d => {
        const o = d.orders[t.tid];
        if (!o) return;
        let n = 0;
        for (const l of o.lines) {
          if (!uids.includes(l.uid) || l.status !== 'sent') continue;
          n++;
          if (offIds.includes(l.uid)) Object.assign(l, { status: 'cancelled', unavail: true, reason: 'Indisponible ' + where, by: me.short, cancelledAt: now });
          else { l.status = 'prep'; l.acceptedAt = now; }
        }
        if (!n) return;
        const ev = [{ kind: 'kds', tid: t.tid, text: lab + (okN ? ' acceptée ' : ' renvoyée ') + where }];
        if (off.length) {
          if (o.bill) o.bill = { ...o.bill, outdated: (o.bill.outdated || 0) + off.length };
          for (const l of off) d.menu[l.id] = { out: true, at: now, by: me.short, station: dest, name: l.name };
          d.inbox = (d.inbox || []).concat([{ id: 'u' + now, kind: 'unavail', table: t.tid, to: o.w || null, at: now, status: 'new', station: dest, by: me.short, lines: off.map(l => ({ id: l.id, qty: l.qty, name: l.name, detail: l.detail })) }]);
          ev.push({ kind: 'kds', tid: t.tid, text: off.map(l => l.qty + ' × ' + l.name).join(', ') + ' indisponible ' + where + ' · ' + lab });
        }
        return ev;
      });
      setUnav(u => { const n = { ...u }; offIds.forEach(id => { delete n[id]; }); return n; });
      if (!off.length) toast(lab + ' acceptée · ' + warned(t));
      else toast(lab + (okN ? ' acceptée · ' : ' · ') + (off.length > 1 ? off.length + ' articles indisponibles' : '1 article indisponible') + ' · ' + warned(t));
      return;
    }
    if (t.status === 'prep') {
      store.update(d => {
        const o = d.orders[t.tid];
        if (!o) return;
        const ls = o.lines.filter(l => uids.includes(l.uid) && (l.status === 'sent' || l.status === 'prep'));
        if (!ls.length) return;
        for (const l of ls) { l.status = 'ready'; l.readyAt = now; }
        o.ready = true;
        return { kind: 'kds', tid: t.tid, text: lab + ' prête ' + where };
      });
      toast(lab + ' prête · ' + warned(t));
      return;
    }
    if (own(t)) { toast(lab + ' · à remettre à la caisse'); return; }
    store.update(() => ({ kind: 'kds', tid: t.tid, text: 'Serveur rappelé · ' + lab }));
    toast((waiterOf(t) || 'Le serveur') + ' est rappelé pour ' + lab);
  };

  const backOnSale = (ids: string[], name: string) => {
    if (ids.some(id => st.menu[id]?.stock)) return toast(stockMsg(name), true);
    store.update(d => { for (const id of ids) delete d.menu[id]; return { kind: 'menu', text: name + ' remis en vente' }; });
    toast(name + ' remis en vente sur les tablettes');
  };

  // what this station took off sale. A supplement that is also an item shows once.
  const outs = useMemo(() => {
    const by = new Map<string, { ids: string[]; name: string; x: NonNullable<typeof st.menu[string]> }>();
    for (const [id, x] of Object.entries(st.menu || {})) {
      if (!isOut(x, now) || (x.station || refs.destOf(refs.byId[id]?.cat || '')) !== dest) continue;
      const name = x.name || refs.byId[id]?.name || id, k = optKey(name);
      const g = by.get(k);
      if (g) g.ids.push(id); else by.set(k, { ids: [id], name, x });
    }
    return [...by.values()];
  }, [st.menu, refs, dest, Math.floor(now / 15000)]); // eslint-disable-line react-hooks/exhaustive-deps
  // « pas encore prêt » whose time has passed: already on sale everywhere; this clears the record
  const expired = Object.entries(st.menu || {}).filter(([, x]) => isExpired(x, now) && x.station === dest).map(([id]) => id);
  const expiredKey = expired.join(',');
  useEffect(() => {
    if (!expired.length) return;
    store.update(d => {
      const gone = expired.filter(id => isExpired(d.menu[id]));
      if (!gone.length) return;
      const names = [...new Set(gone.map(id => d.menu[id].name || refs.byId[id]?.name || id))];
      for (const id of gone) delete d.menu[id];
      return { kind: 'menu', text: names.join(', ') + ' prêt · de retour en vente' };
    });
  }, [expiredKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const cols: { k: Status; title: string; sub: string; list: Ticket[]; empty: string; emptySub: string; icon: string }[] = [
    { k: 'new', title: 'Nouveaux', sub: 'Touchez ce qui manque', list: nw, empty: 'Aucune nouvelle commande', emptySub: 'Les bons des serveurs arrivent ici avec un signal sonore.', icon: 'notifications' },
    { k: 'prep', title: 'En préparation', sub: 'Touchez un article quand il est prêt', list: pr, empty: 'Rien en préparation', emptySub: 'Acceptez un bon pour commencer.', icon: cu ? 'skillet' : 'local_bar' },
    { k: 'ready', title: 'Prêts', sub: 'En attente du serveur', list: rd, empty: 'Rien en attente', emptySub: 'Les bons prêts restent ici jusqu’au service.', icon: 'room_service' },
  ];

  return (
    <div className={cx('kds', cu ? 'is-cui' : 'is-bar', embedded && 'embedded')}>
      {embedded ? (
        <header className="kds-head">
          <span className="kds-counts tnum">{plural(nw.length, 'nouveau', 'nouveaux')} · {pr.length} en préparation · {plural(rd.length, 'prêt', 'prêts')}</span>
          <div className="grow" />
          <button type="button" className="kds-tool" onClick={() => setPhone(true)}>
            <Icon name="add_call" /><span className="kds-tool-text">Commande tél.</span>
          </button>
          <button type="button" className="kds-tool" onClick={() => setSheet('soldout')}>
            <Icon name="remove_shopping_cart" /><span className="kds-tool-text">Épuisés</span>
          </button>
          <button type="button" className="kds-tool" onClick={toggleSound} aria-pressed={sound}>
            <Icon name={sound ? 'volume_up' : 'volume_off'} /><span className="kds-tool-text">{sound ? 'Son activé' : 'Son coupé'}</span>
          </button>
        </header>
      ) : (
      <header className="kds-head">
        <span className="kds-mark"><Icon name={cu ? 'skillet' : 'local_bar'} /></span>
        <div className="kds-title">
          <h1>{cu ? 'Cuisine' : 'Bar'}</h1>
          <span className="muted">{st.settings?.name || 'Au Village'}</span>
        </div>
        <span className="kds-counts tnum">{plural(nw.length, 'nouveau', 'nouveaux')} · {pr.length} en préparation · {plural(rd.length, 'prêt', 'prêts')}</span>
        <div className="grow" />
        <button type="button" className="kds-tool" onClick={() => setPhone(true)}>
          <Icon name="add_call" /><span className="kds-tool-text">Commande tél.</span>
        </button>
        <button type="button" className="kds-tool" onClick={() => setSheet('soldout')}>
          <Icon name="remove_shopping_cart" /><span className="kds-tool-text">Épuisés</span>
        </button>
        <button type="button" className="kds-tool" onClick={() => setSheet('print')} aria-pressed={printOn}>
          <Icon name={printOn ? 'print' : 'print_disabled'} /><span className="kds-tool-text">{printOn ? 'Bons imprimés' : 'Bons papier'}</span>
        </button>
        <button type="button" className="kds-tool" onClick={toggleSound} aria-pressed={sound}>
          <Icon name={sound ? 'volume_up' : 'volume_off'} /><span className="kds-tool-text">{sound ? 'Son activé' : 'Son coupé'}</span>
        </button>
        <div className="kds-me">
          <Avatar ini={me.ini} />
          <span className="kds-me-text"><b>{me.name}</b><span className="faint">{me.role || (cu ? 'Cuisine' : 'Bar')}</span></span>
        </div>
        <button type="button" className="kds-tool icon-only" onClick={() => void logout()} title="Se déconnecter" aria-label="Se déconnecter"><Icon name="logout" /></button>
        <Clock now={now} className="kds-clock" />
      </header>
      )}

      {voids.length > 0 && (
        <button type="button" className="kds-void" onClick={() => setVoids([])}>
          <Icon name="block" />
          <span className="grow">{voids.map(x => (
            <span key={x.id}><b>{x.title || 'Table ' + x.table} annulée par {actorOf(x.till)} · ne pas préparer</b>{x.lines.filter(l => l.dest === dest && l.todo).map(l => l.qty + ' × ' + l.name).join(', ')}</span>
          ))}</span>
          <span className="ok">Vu</span>
        </button>
      )}

      {stock.data && <LowStockBar data={stock.data} cu={cu} onAsked={stock.reload} />}

      {outs.length > 0 && (
        <div className="kds-outs">
          <span className="kds-outs-label"><Icon name="remove_shopping_cart" />Retirés de la carte</span>
          <div className="kds-outs-list">
            {outs.map(({ ids, name, x }) => (
              <button key={ids[0]} type="button" className={cx('kds-out', !!x.until && 'soon')} onClick={() => backOnSale(ids, name)} aria-label={'Remettre en vente : ' + name}>
                {x.until && <Icon name="schedule" />}{name}<span className="at">{x.until ? outLabel(x).toLowerCase() : x.stock ? 'stock à 0' : 'depuis ' + hm(x.at)}</span><Icon name="close" />
              </button>
            ))}
          </div>
          <span className="kds-outs-hint">Touchez pour remettre en vente</span>
        </div>
      )}


      <main className="kds-board">
        {cols.map(c => (
          <section key={c.k} className={cx('kds-col', 'c-' + c.k, tab === c.k && 'on')}>
            <div className="kds-col-head">
              <h2>{c.title}</h2><span className="n tnum">{c.list.length}</span><span className="sub">{c.sub}</span>
            </div>
            <div className="kds-col-body scroll">
              {c.list.length ? (
                <div className="kds-cards">
                  {c.list.map(t => (
                    <TicketCard key={t.id} t={t} now={now} cu={cu} refs={refs} flash={!!flash[t.id]} unav={unav} lineStock={lineStock}
                      onPrint={() => { printTickets([t], ticketCtx(dest)); markPrinted(dest, [t]); }}
                      onLine={uid => {
                        if (t.status === 'prep') tick(t, uid);
                        else if (t.status === 'new') setUnav(u => ({ ...u, [uid]: !u[uid] }));
                      }}
                      onAct={() => act(t)} />
                  ))}
                </div>
              ) : <div className="kds-empty"><Empty icon={c.icon} title={c.empty}>{c.emptySub}</Empty></div>}
            </div>
          </section>
        ))}
      </main>

      {/* after the board so the column titles come first for screen readers; shown above it on narrow screens */}
      {sheet === 'soldout' && <SoldOutSheet dest={dest} onClose={() => setSheet(null)} />}
      {phone && <PhoneOrder me={me.id} onClose={closePhone} />}
      {sheet === 'print' && <PrintSheet stations={[dest]} where="kds" onClose={() => setSheet(null)} onChange={() => setPrintOn(autoPrintOn(dest, 'kds'))} />}

      <nav className="kds-tabs" role="tablist">
        {cols.map(c => (
          <button key={c.k} type="button" role="tab" aria-selected={tab === c.k} className={cx('kds-tab', 'c-' + c.k, tab === c.k && 'on')} onClick={() => setTab(c.k)}>
            {c.title}<span className="n tnum">{c.list.length}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}

function TicketCard({ t, now, cu, refs, flash, unav, lineStock, onLine, onAct, onPrint }: {
  t: Ticket; now: number; cu: boolean; refs: Refs; flash: boolean; unav: Record<string, boolean>;
  lineStock: (l: TLine) => { text: string; low: boolean } | null;
  onLine: (uid: string) => void; onAct: () => void; onPrint: () => void;
}) {
  const ref = t.status === 'ready' ? t.readyAt : t.sentAt;
  const secs = Math.max(0, Math.floor((now - ref) / 1000)), mins = secs / 60;
  const live = t.lines.filter(l => !l.cancelled);
  // the limit set on each dish's category; the ticket takes the colour of its most urgent dish
  const lateOf = (l: TLine) => refs.cats.find(c => c.id === refs.byId[l.id]?.cat)?.late;
  const lvl = t.status === 'ready' ? (mins < 3 ? 'ok' : mins < 6 ? 'warn' : 'bad')
    : worstOf(live.filter(l => !l.ready).map(l => levelOf(mins, lateOf(l), cu ? 'cuisine' : 'bar')));
  const isNew = t.status === 'new', isPrep = t.status === 'prep';
  const ticked = live.filter(l => l.ready).length;
  const nOff = isNew ? live.filter(l => unav[l.uid]).length : 0;
  const w = t.w ? refs.person(t.w) : null;
  const zone = refs.zoneOfTable(t.tid);
  const kind = kindOf(t, zone);

  const [actLabel, actCls] = isNew
    ? nOff && nOff === live.length ? ['Tout indisponible', 'danger'] : ['Accepter' + (nOff ? ' · ' + nOff + ' indispo.' : ''), 'primary']
    : isPrep ? ['Prêt', 'station'] : ['Rappeler', 'outline'];

  return (
    <article className={cx('kds-card', 's-' + t.status, flash && 'flash')}>
      <div className="kds-card-head">
        <span className="kds-label">{t.tid}</span>
        <span className="grow kds-kind">
          <b>{kind || label(t)}</b>
          {w ? <span className="kds-waiter"><Icon name="person" size={18} /><span>{w.short}</span></span>
            : <span className="muted">Client · serveur de zone</span>}
        </span>
        <span className={cx('kds-timer tnum', lvl)}><Icon name="timer" />{mmss(secs)}</span>
        <button type="button" className="kds-print" onClick={onPrint} title="Imprimer ce bon" aria-label={'Imprimer le bon ' + t.tid}><Icon name="print" /></button>
      </div>
      <div className="kds-lines">
        {t.lines.map(l => {
          const pick = isNew && !l.cancelled && l.sent, off = pick && !!unav[l.uid];
          const check = isPrep && !l.cancelled && !l.req, isDone = l.ready;
          const timed = !isNew && !l.cancelled;
          const flag = l.cancelled ? [l.unavail ? 'Indisponible · retiré de la commande' : 'Annulé par ' + actorOf(l.till) + ' · ne pas préparer', 'bad']
            : off ? ['Le serveur sera prévenu', 'bad']
            : l.req ? ['Annulation demandée · attendez la réponse', 'warn']
            : l.mgrEdit ? ['Quantité modifiée par ' + actorOf(l.till), 'warn']
            : l.mgrAdd ? ['Ajouté par ' + actorOf(l.till), 'warn'] : null;
          return (
            <button key={l.uid} type="button" className={cx('kds-line', (l.cancelled || off) && 'struck', check && isDone && 'checked', (pick || (check && !isDone)) && 'tap')}
              disabled={!pick && !(check && !isDone)} onClick={() => onLine(l.uid)}>
              <span className="q tnum">{l.qty}×</span>
              <span className="grow kds-line-text">
                <span className="kds-dish">
                  <span className="name">{l.name}</span>
                  {/* the kitchen knows the portion by the price of one, sides included */}
                  {cu && l.unit > 0 && <span className="price tnum">{money(l.unit)}</span>}
                </span>
                {l.take && !t.take && <span className="take"><Icon name="takeout_dining" />À emporter</span>}
                {l.detail && <span className="detail">{l.detail}</span>}
                {l.note && <span className="note">{l.note}</span>}
                {t.status !== 'ready' && !l.cancelled && !off && <StockNote s={lineStock(l)} />}
                {flag && <span className={cx('flag', flag[1])}>{flag[0]}</span>}
              </span>
              {pick && <span className={cx('avail', off && 'off')}><Icon name={off ? 'block' : 'check_circle'} />{off ? 'Indisponible' : 'Disponible'}</span>}
              {timed && <LineTimer l={l} now={now} cu={cu} late={lateOf(l)} />}
              {(check || (t.status === 'ready' && !l.cancelled)) && <span className={cx('tick', isDone && 'on')}>{isDone && <Icon name="check" />}</span>}
            </button>
          );
        })}
      </div>
      <div className="kds-card-foot">
        <span className="grow faint tnum kds-meta">
          {isNew ? 'Envoyé à ' + hm(t.sentAt) + (nOff ? ' · ' + nOff + ' retiré' + (nOff > 1 ? 's' : '') : '')
            : isPrep ? 'Accepté à ' + hm(t.acceptedAt) + ' · ' + ticked + '/' + live.length + ' prêts'
            : 'Prêt à ' + hm(t.readyAt)}
        </span>
        <button type="button" className={cx('kds-act', actCls)} onClick={onAct}>{actLabel}</button>
      </div>
    </article>
  );
}

/** a dish's own timer: from when it was sent until the cook ticks it ready, then it stays still and turns green */
function LineTimer({ l, now, cu, late }: { l: TLine; now: number; cu: boolean; late?: number }) {
  const secs = Math.max(0, Math.floor(((l.readyAt || now) - l.sentAt) / 1000)), mins = secs / 60;
  const lvl = l.readyAt ? 'done' : levelOf(mins, late, cu ? 'cuisine' : 'bar');
  return (
    <span className={cx('kds-ltimer tnum', lvl)} title={l.readyAt ? 'Prêt à ' + hm(l.readyAt) + ' · en ' + mmss(secs) : 'En attente depuis ' + mmss(secs)}>
      <Icon name={l.readyAt ? 'check_circle' : 'timer'} />{mmss(secs)}
    </span>
  );
}
